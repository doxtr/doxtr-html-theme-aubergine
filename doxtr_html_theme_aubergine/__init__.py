"""Default Aubergine Sphinx HTML theme with PyData-style layout and smart search."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from docutils.utils import unescape
from sphinx.util import logging

from doxtr_theme_core import (
    activate_brand_theme,
    add_config_value_if_missing,
    get_active_theme,
    has_explicit_brand_config,
    register_renderer,
)

from .navigation import extract_top_nav_items, get_top_nav_kind, resolve_navigation_expand
from .search_index import SearchIndexBuilder, extract_article_html

__version__ = "0.4.4"

logger = logging.getLogger(__name__)

THEME_DIR = Path(__file__).resolve().parent
HTML_BUILDERS = frozenset({"html", "dirhtml", "singlehtml", "readthedocs"})

# Register immediately so setup_brand_theme("aubergine") resolves this HTML renderer.
register_renderer(
    "html",
    "aubergine",
    "doxtr_html_theme_aubergine",
    html_theme_name="doxtr_aubergine",
)


def _is_html_builder(app: Any) -> bool:
    builder = getattr(app, "builder", None)
    if builder is None:
        return False
    name = str(getattr(builder, "name", "") or "").lower()
    if name.startswith("epub"):
        return False
    is_html = getattr(builder, "format", None) == "html" or name in HTML_BUILDERS
    if not is_html:
        return False
    theme = getattr(builder, "theme", None)
    if theme is not None and hasattr(theme, "get_theme_dirs"):
        dirs = {Path(str(d)).resolve() for d in theme.get_theme_dirs()}
        return THEME_DIR.resolve() in dirs
    return True


def _has_sphinx_needs(app: Any) -> bool:
    exts = set((getattr(app, "extensions", None) or {}).keys())
    cfg_exts = getattr(getattr(app, "config", None), "extensions", None) or ()
    exts.update(str(e) for e in cfg_exts)
    return bool({"sphinx_needs", "sphinxcontrib.needs"} & exts)


def _get_collector(app: Any) -> SearchIndexBuilder:
    collector = getattr(app, "_doxtr_search_collector", None)
    if collector is None:
        collector = SearchIndexBuilder()
        app._doxtr_search_collector = collector
    return collector


def _on_builder_inited(app: Any) -> None:
    if not _is_html_builder(app):
        return
    if _has_sphinx_needs(app):
        app.add_css_file("doxtr-aubergine-needs.css", priority=875)
    app.add_js_file("doxtr-nav.js", priority=650)
    app.add_js_file("doxtr-lightbox.js", priority=700)
    app.add_js_file("doxtr-search-index.js", priority=750)
    app.add_js_file("doxtr-search.js", priority=800)


def _warn_invalid_navigation_expand(app: Any, raw: Any) -> None:
    warned = getattr(app, "_doxtr_warned_nav_expand", None)
    if warned is None:
        warned = set()
        app._doxtr_warned_nav_expand = warned
    marker = repr(raw)
    if marker in warned:
        return
    warned.add(marker)
    logger.warning(
        "[Doxtr HTML Aubergine] Unknown navigation_expand value %r; expected 'current', 'current_subtree', or 'all'. Falling back to 'current'.",
        raw,
    )


def _on_html_page_context(
    app: Any,
    pagename: str,
    templatename: str,
    context: dict[str, Any],
    doctree: Any,
) -> None:
    if not _is_html_builder(app):
        return
    context["doxtr_top_nav_kind"] = get_top_nav_kind(app.config)
    context["doxtr_top_nav_items"] = extract_top_nav_items(app, pagename, context)
    context["doxtr_navigation_expand"] = resolve_navigation_expand(
        app.config,
        context,
        warn=lambda raw: _warn_invalid_navigation_expand(app, raw),
    )
    body = context.get("body") or ""
    raw_title = context.get("title") or pagename
    clean_title = unescape(str(raw_title))
    if "<" in clean_title:
        import re

        clean_title = re.sub(r"<[^>]+>", "", clean_title)
    _get_collector(app).add_html_page(pagename, clean_title, body)


def _on_build_finished(app: Any, exception: Exception | None) -> None:
    if exception is not None or not _is_html_builder(app):
        return
    try:
        outdir = Path(app.outdir)
        collector = _get_collector(app)
        found_docs = set(getattr(getattr(app, "env", None), "found_docs", ()) or ())
        # Drop removed pages if any
        for cached_name in list(collector.pages):
            if found_docs and cached_name not in found_docs:
                del collector.pages[cached_name]
        # Backfill unchanged pages during incremental builds directly from built HTML
        for docname in sorted(found_docs):
            if docname in collector.pages or docname in {"search", "genindex", "modindex"}:
                continue
            html_file = outdir / f"{docname}.html"
            if html_file.is_file():
                page_title, article_html = extract_article_html(
                    html_file.read_text(encoding="utf-8", errors="ignore")
                )
                collector.add_html_page(docname, unescape(page_title or docname), article_html)

        static_dir = outdir / "_static"
        collector.write_outputs(static_dir)
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning("[Doxtr HTML Aubergine] Could not write search index: %s", exc)


def setup(app: Any) -> dict[str, Any]:
    """Sphinx extension entry point for ``doxtr_html_theme_aubergine``."""
    app.setup_extension("doxtr_html_theme_core")
    add_config_value_if_missing(app, "doxtr_navigation_expand", None, "html")

    # Apply Aubergine palette/fonts if registered and user hasn't picked another brand
    try:
        import doxtr_theme_aubergine  # noqa: F401
    except ImportError:
        pass
    active = get_active_theme(app.config)
    if active.name == "core" and not has_explicit_brand_config(app.config):
        activate_brand_theme(app, "aubergine")

    app.add_html_theme("doxtr_aubergine", str(THEME_DIR))
    app.add_html_theme("doxtr_html_theme_aubergine", str(THEME_DIR))
    app.add_html_theme("aubergine", str(THEME_DIR))
    app.connect("builder-inited", _on_builder_inited)
    app.connect("html-page-context", _on_html_page_context)
    app.connect("build-finished", _on_build_finished)

    return {
        "version": __version__,
        "parallel_read_safe": True,
        "parallel_write_safe": True,
    }
