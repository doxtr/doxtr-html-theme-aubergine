"""Build-time positional full-text search indexer with orthography folding."""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass, field
from html import unescape as html_unescape
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

# Unicode alphanumeric token splitter matching JavaScript ``/[\p{L}\p{N}]+/gu``
_TOKEN_RE = re.compile(r"[^\W_]+", re.UNICODE)

# Orthography & diacritic transliteration maps mirrored byte-for-byte in doxtr-search.js
_STRIP_MAP = str.maketrans(
    {
        "ß": "ss",
        "ø": "o",
        "æ": "ae",
        "œ": "oe",
        "ł": "l",
        "đ": "d",
        "ð": "d",
        "þ": "th",
    }
)
_EXPAND_UMLAUT_MAP = str.maketrans(
    {
        "ä": "ae",
        "ö": "oe",
        "ü": "ue",
        "ß": "ss",
        "ø": "oe",
        "æ": "ae",
        "œ": "oe",
        "ł": "l",
        "đ": "d",
        "ð": "d",
        "þ": "th",
    }
)

MASK_TITLE = 1
MASK_HEADING = 2
MASK_BODY = 4
_TITLE_BODY_GAP = 100


def _strip_combining(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in nfkd if unicodedata.category(ch) != "Mn")


def strip_diacritics(token: str) -> str:
    """Fold ``König`` -> ``konig``, ``Straße`` -> ``strasse``, ``café`` -> ``cafe``."""
    lowered = token.casefold().translate(_STRIP_MAP)
    return _strip_combining(lowered)


def expand_umlauts(token: str) -> str:
    """Fold German digraph spellings ``König`` -> ``koenig``, ``Über`` -> ``ueber``."""
    lowered = token.casefold().translate(_EXPAND_UMLAUT_MAP)
    return _strip_combining(lowered)


def fold_token_variants(token: str) -> set[str]:
    """Return all folded index keys for a single token."""
    variants = {strip_diacritics(token), expand_umlauts(token)}
    return {v for v in variants if v}


def tokenize_words(text: str) -> list[str]:
    """Split *text* into raw word tokens matching JS ``/[\p{L}\p{N}]+/gu``."""
    return _TOKEN_RE.findall(text or "")


@dataclass
class _SectionRecord:
    url: str
    page_title: str
    heading: str
    body_text: str


class _BodySectionParser(HTMLParser):
    """Extract clean section-level text + anchor targets from Sphinx body HTML."""

    _SKIP_TAGS = frozenset({"script", "style", "noscript"})

    def __init__(self, base_url: str, page_title: str) -> None:
        super().__init__(convert_charrefs=True)
        self.base_url = base_url
        self.page_title = page_title
        self.sections: list[_SectionRecord] = []
        self._skip_depth = 0
        self._in_heading_tag: str | None = None
        self._in_headerlink = False
        self._current_anchor = ""
        self._current_heading = page_title
        self._pending_section_ids: list[str] = []
        self._heading_buf: list[str] = []
        self._body_buf: list[str] = []

    def _flush(self) -> None:
        body = " ".join(" ".join(self._body_buf).split())
        heading = " ".join(" ".join(self._heading_buf).split()) or self._current_heading
        if body or heading != self.page_title:
            url = f"{self.base_url}#{self._current_anchor}" if self._current_anchor else self.base_url
            self.sections.append(
                _SectionRecord(
                    url=url,
                    page_title=self.page_title,
                    heading=heading,
                    body_text=body,
                )
            )
        self._body_buf.clear()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        attr_map = dict(attrs)
        if tag_l in self._SKIP_TAGS:
            self._skip_depth += 1
            return
        if self._skip_depth:
            return
        cls = attr_map.get("class") or ""
        if tag_l == "a" and "headerlink" in cls.split():
            self._in_headerlink = True
            return
        if tag_l == "section" and attr_map.get("id"):
            self._pending_section_ids.append(attr_map["id"] or "")
        elif tag_l in {"h1", "h2", "h3", "h4"}:
            self._flush()
            self._in_heading_tag = tag_l
            self._heading_buf.clear()
            heading_id = attr_map.get("id") or (
                self._pending_section_ids[-1] if self._pending_section_ids else ""
            )
            self._current_anchor = heading_id
        elif tag_l in {"p", "li", "dt", "dd", "td", "th", "blockquote", "pre", "div"}:
            self._body_buf.append(" ")

    def handle_endtag(self, tag: str) -> None:
        tag_l = tag.lower()
        if tag_l in self._SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
            return
        if self._skip_depth:
            return
        if tag_l == "a" and self._in_headerlink:
            self._in_headerlink = False
            return
        if self._in_heading_tag == tag_l:
            self._in_heading_tag = None
            text = " ".join(" ".join(self._heading_buf).split())
            if text:
                self._current_heading = text
        elif tag_l == "section" and self._pending_section_ids:
            self._pending_section_ids.pop()

    def handle_data(self, data: str) -> None:
        if self._skip_depth or self._in_headerlink:
            return
        if self._in_heading_tag:
            self._heading_buf.append(data)
        else:
            self._body_buf.append(data)

    def finalize(self) -> list[_SectionRecord]:
        self._flush()
        if not self.sections and (self.page_title or self._body_buf):
            self.sections.append(
                _SectionRecord(
                    url=self.base_url,
                    page_title=self.page_title,
                    heading=self.page_title,
                    body_text=" ".join(" ".join(self._body_buf).split()),
                )
            )
        return self.sections


def extract_article_html(full_html: str) -> tuple[str, str]:
    """Extract ``(<title>, <article> inner HTML)`` from a rendered Sphinx HTML file."""
    title = ""
    tm = re.search(r"<title>(.*?)</title>", full_html, re.DOTALL | re.IGNORECASE)
    if tm:
        plain = html_unescape(re.sub(r"<[^>]+>", "", tm.group(1)))
        title = re.sub(r"\s*[—–]\s*[^—–]+$", "", plain).strip()

    art_start = re.search(r'<article\b[^>]*class="[^"]*doxtr-article[^"]*"[^>]*>', full_html)
    if art_start:
        start = art_start.end()
        end = full_html.find("</article>", start)
        if end != -1:
            return title, full_html[start:end]
    return title, full_html


@dataclass
class SearchIndexBuilder:
    """Accumulates rendered HTML sections into a positional inverted search index."""

    pages: dict[str, _SectionRecord | list[_SectionRecord]] = field(default_factory=dict)

    def add_html_page(self, pagename: str, page_title: str, body_html: str) -> None:
        """Parse rendered Sphinx *body_html* and store section documents."""
        if pagename in {"search", "genindex", "modindex"}:
            return
        url = f"{pagename}.html"
        parser = _BodySectionParser(url, page_title or pagename)
        parser.feed(body_html or "")
        parser.close()
        sections = parser.finalize()
        if sections:
            self.pages[pagename] = sections

    def build_payload(self) -> dict[str, Any]:
        """Compile all added sections into the JSON search index schema."""
        docs: list[dict[str, Any]] = []
        # term -> doc_id -> [field_mask, positions]
        postings_map: dict[str, dict[int, list[Any]]] = {}

        def _record(doc_id: int, term: str, mask: int, pos: int) -> None:
            per_doc = postings_map.setdefault(term, {})
            entry = per_doc.get(doc_id)
            if entry is None:
                per_doc[doc_id] = [mask, [pos]]
            else:
                entry[0] |= mask
                if pos not in entry[1]:
                    entry[1].append(pos)

        for pagename in sorted(self.pages):
            records = self.pages[pagename]
            if not isinstance(records, list):
                records = [records]
            for sec in records:
                doc_id = len(docs)
                snippet = sec.body_text[:280].strip()
                if len(sec.body_text) > 280:
                    snippet = snippet.rsplit(" ", 1)[0] + "..."
                docs.append(
                    {
                        "id": doc_id,
                        "url": sec.url,
                        "title": sec.page_title,
                        "section": sec.heading,
                        "text": sec.body_text,
                        "snippet": snippet,
                    }
                )

                pos = 0
                for tok in tokenize_words(sec.page_title):
                    for variant in fold_token_variants(tok):
                        _record(doc_id, variant, MASK_TITLE, pos)
                    pos += 1

                pos += _TITLE_BODY_GAP
                for tok in tokenize_words(sec.heading):
                    for variant in fold_token_variants(tok):
                        _record(doc_id, variant, MASK_HEADING | MASK_BODY, pos)
                    pos += 1

                for tok in tokenize_words(sec.body_text):
                    for variant in fold_token_variants(tok):
                        _record(doc_id, variant, MASK_BODY, pos)
                    pos += 1

        postings: dict[str, list[list[Any]]] = {}
        for term in sorted(postings_map):
            rows = []
            for doc_id in sorted(postings_map[term]):
                mask, positions = postings_map[term][doc_id]
                rows.append([doc_id, mask, positions])
            postings[term] = rows

        return {
            "version": 1,
            "docs": docs,
            "postings": postings,
        }

    def write_outputs(self, static_dir: Path) -> Path:
        """Write ``_static/doxtr-search-index.json`` and JS fallback."""
        static_dir.mkdir(parents=True, exist_ok=True)
        payload = self.build_payload()
        json_text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        json_path = static_dir / "doxtr-search-index.json"
        json_path.write_text(json_text, encoding="utf-8")
        # Inline fallback script for local file:// viewing without HTTP server
        (static_dir / "doxtr-search-index.js").write_text(
            f"window.__DOXTR_SEARCH_INDEX__ = {json_text};\n",
            encoding="utf-8",
        )
        return json_path
