(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.DoxtrSearch = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  "use strict";

  const MASK_TITLE = 1;
  const MASK_HEADING = 2;
  const MASK_BODY = 4;

  const STRIP_CHAR_MAP = {
    ß: "ss",
    ø: "o",
    æ: "ae",
    œ: "oe",
    ł: "l",
    đ: "d",
    ð: "d",
    þ: "th",
  };

  const EXPAND_UMLAUT_MAP = {
    ä: "ae",
    ö: "oe",
    ü: "ue",
    ß: "ss",
    ø: "oe",
    æ: "ae",
    œ: "oe",
    ł: "l",
    đ: "d",
    ð: "d",
    þ: "th",
  };

  function stripDiacritics(str) {
    const mapped = String(str || "")
      .toLowerCase()
      .replace(/[ßøæœłđðþ]/g, (ch) => STRIP_CHAR_MAP[ch] || ch);
    return mapped.normalize("NFKD").replace(/\p{Mn}+/gu, "");
  }

  function expandUmlauts(str) {
    const mapped = String(str || "")
      .toLowerCase()
      .replace(/[äöüßøæœłđðþ]/g, (ch) => EXPAND_UMLAUT_MAP[ch] || ch);
    return mapped.normalize("NFKD").replace(/\p{Mn}+/gu, "");
  }

  function foldTokenVariants(token) {
    const out = new Set();
    const s = stripDiacritics(token);
    const e = expandUmlauts(token);
    if (s) out.add(s);
    if (e) out.add(e);
    return Array.from(out);
  }

  function tokenizeWords(text) {
    const m = String(text || "").match(/[\p{L}\p{N}]+/gu);
    return m || [];
  }

  function wildcardToRegex(pattern) {
    const escaped = String(pattern || "").replace(/[.+^${}()|[\]\\]/g, "\\$&");
    const regexStr = "^" + escaped.replace(/\*/g, ".*").replace(/\?/g, ".") + "$";
    return new RegExp(regexStr);
  }

  function tokenizeQuery(input) {
    const tokens = [];
    const src = String(input || "");
    let i = 0;

    while (i < src.length) {
      if (/\s/.test(src[i])) {
        i += 1;
        continue;
      }
      if (src[i] === "(") {
        tokens.push({ type: "LPAREN", value: "(" });
        i += 1;
        continue;
      }
      if (src[i] === ")") {
        tokens.push({ type: "RPAREN", value: ")" });
        i += 1;
        continue;
      }
      if (src[i] === '"') {
        i += 1;
        let phrase = "";
        while (i < src.length && src[i] !== '"') {
          phrase += src[i];
          i += 1;
        }
        if (i < src.length && src[i] === '"') i += 1;
        tokens.push({ type: "PHRASE", value: phrase });
        continue;
      }

      let raw = "";
      while (i < src.length && !/[\s()]/.test(src[i])) {
        raw += src[i];
        i += 1;
      }

      const proxMatch = raw.match(/^(NEAR|BEFORE|AFTER)(?:\/(\d+))?$/i);
      if (proxMatch) {
        tokens.push({
          type: "PROX",
          op: proxMatch[1].toUpperCase(),
          dist: proxMatch[2] ? Math.max(1, parseInt(proxMatch[2], 10)) : 10,
        });
        continue;
      }

      const upper = raw.toUpperCase();
      if (upper === "AND" || upper === "OR" || upper === "NOT") {
        tokens.push({ type: upper, value: upper });
        continue;
      }

      tokens.push({ type: "TERM", value: raw });
    }
    return tokens;
  }

  function parseQuery(input) {
    const tokens = tokenizeQuery(input);
    let pos = 0;

    function peek() {
      return tokens[pos] || null;
    }

    function consume() {
      const tok = tokens[pos] || null;
      pos += 1;
      return tok;
    }

    function parseOr() {
      let left = parseAnd();
      while (peek() && peek().type === "OR") {
        consume();
        const right = parseAnd();
        if (left && right) left = { type: "OR", left, right };
        else left = left || right;
      }
      return left;
    }

    function isPrimaryStart(tok) {
      return (
        tok &&
        (tok.type === "TERM" ||
          tok.type === "PHRASE" ||
          tok.type === "LPAREN" ||
          tok.type === "NOT")
      );
    }

    function parseAnd() {
      let left = parseProx();
      while (peek()) {
        const tok = peek();
        if (tok.type === "AND") {
          consume();
          const right = parseProx();
          if (left && right) left = { type: "AND", left, right };
          else left = left || right;
        } else if (isPrimaryStart(tok)) {
          const right = parseProx();
          if (left && right) left = { type: "AND", left, right };
          else left = left || right;
        } else {
          break;
        }
      }
      return left;
    }

    function parseProx() {
      let left = parseUnary();
      while (peek() && peek().type === "PROX") {
        const opTok = consume();
        const right = parseUnary();
        if (left && right) {
          left = {
            type: "PROX",
            op: opTok.op,
            dist: opTok.dist,
            left,
            right,
          };
        }
      }
      return left;
    }

    function parseUnary() {
      const tok = peek();
      if (!tok) return null;
      if (tok.type === "NOT") {
        consume();
        const inner = parseUnary();
        return inner ? { type: "NOT", inner } : null;
      }
      if (tok.type === "TERM" && tok.value.startsWith("-") && tok.value.length > 1) {
        consume();
        return {
          type: "NOT",
          inner: buildTermNode(tok.value.slice(1)),
        };
      }
      return parsePrimary();
    }

    function buildTermNode(raw) {
      let field = "any";
      let term = raw;
      const colonIdx = raw.indexOf(":");
      if (colonIdx > 0) {
        const prefix = raw.slice(0, colonIdx).toLowerCase();
        if (
          prefix === "title" ||
          prefix === "heading" ||
          prefix === "section" ||
          prefix === "body"
        ) {
          field = prefix === "section" ? "heading" : prefix;
          term = raw.slice(colonIdx + 1);
        }
      }
      return { type: "TERM", field, value: term };
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) return null;
      if (tok.type === "LPAREN") {
        consume();
        const inner = parseOr();
        if (peek() && peek().type === "RPAREN") consume();
        return inner;
      }
      if (tok.type === "PHRASE") {
        consume();
        return { type: "PHRASE", value: tok.value };
      }
      if (tok.type === "TERM") {
        consume();
        return buildTermNode(tok.value);
      }
      // Recover gracefully from stray binary operators
      consume();
      return parsePrimary();
    }

    return parseOr();
  }

  function fieldMaskFor(field) {
    if (field === "title") return MASK_TITLE;
    if (field === "heading") return MASK_HEADING;
    if (field === "body") return MASK_BODY;
    return MASK_TITLE | MASK_HEADING | MASK_BODY;
  }

  function lookupWordSpans(index, word, field) {
    const requiredMask = fieldMaskFor(field || "any");
    const result = new Map();
    const postings = index.postings || {};
    const hasWildcard = /[*?]/.test(word);

    let keys = [];
    if (hasWildcard) {
      const patterns = foldTokenVariants(word).map(wildcardToRegex);
      keys = Object.keys(postings).filter((k) => patterns.some((re) => re.test(k)));
    } else {
      keys = foldTokenVariants(word);
    }

    for (const key of keys) {
      const rows = postings[key];
      if (!rows) continue;
      for (const [docId, mask, positions] of rows) {
        if ((mask & requiredMask) === 0) continue;
        let entry = result.get(docId);
        if (!entry) {
          entry = { spans: [], score: 0 };
          result.set(docId, entry);
        }
        for (const p of positions) {
          entry.spans.push([p, p]);
        }
        entry.score += positions.length + (mask & MASK_TITLE ? 4 : 0) + (mask & MASK_HEADING ? 2 : 0);
      }
    }
    return result;
  }

  function evalPhrase(index, phraseText) {
    const words = tokenizeWords(phraseText);
    const out = new Map();
    if (!words.length) return out;
    if (words.length === 1) return lookupWordSpans(index, words[0], "any");

    const wordMaps = words.map((w) => lookupWordSpans(index, w, "any"));
    const firstMap = wordMaps[0];
    for (const [docId, firstData] of firstMap.entries()) {
      const posSets = wordMaps.slice(1).map((m) => {
        const d = m.get(docId);
        return d ? new Set(d.spans.map((s) => s[0])) : null;
      });
      if (posSets.some((s) => !s)) continue;

      const matchedSpans = [];
      for (const [start] of firstData.spans) {
        let ok = true;
        for (let k = 1; k < words.length; k++) {
          if (!posSets[k - 1].has(start + k)) {
            ok = false;
            break;
          }
        }
        if (ok) matchedSpans.push([start, start + words.length - 1]);
      }
      if (matchedSpans.length) {
        out.set(docId, {
          spans: matchedSpans,
          score: matchedSpans.length * words.length * 2,
        });
      }
    }
    return out;
  }

  function evalProx(op, dist, leftMap, rightMap) {
    const out = new Map();
    for (const [docId, leftData] of leftMap.entries()) {
      const rightData = rightMap.get(docId);
      if (!rightData) continue;

      const matchedSpans = [];
      for (const [a1, a2] of leftData.spans) {
        for (const [b1, b2] of rightData.spans) {
          let matches = false;
          if (op === "BEFORE") {
            const delta = b1 - a2;
            matches = delta > 0 && delta <= dist;
          } else if (op === "AFTER") {
            const delta = a1 - b2;
            matches = delta > 0 && delta <= dist;
          } else {
            // NEAR /n: works in either direction within distance `dist`
            const fwd = b1 - a2;
            const rev = a1 - b2;
            matches = (fwd >= 0 && fwd <= dist) || (rev >= 0 && rev <= dist);
          }
          if (matches) {
            matchedSpans.push([Math.min(a1, b1), Math.max(a2, b2)]);
          }
        }
      }
      if (matchedSpans.length) {
        out.set(docId, {
          spans: matchedSpans,
          score: leftData.score + rightData.score + 5,
        });
      }
    }
    return out;
  }

  function allDocIds(index) {
    return (index.docs || []).map((d) => d.id);
  }

  function evalAst(index, node) {
    if (!node) return new Map();
    switch (node.type) {
      case "TERM": {
        const subTerms = tokenizeWords(node.value.replace(/[*?]/g, "")) .length
          ? [node.value]
          : tokenizeWords(node.value);
        if (!subTerms.length) return new Map();
        return lookupWordSpans(index, node.value, node.field);
      }
      case "PHRASE":
        return evalPhrase(index, node.value);
      case "AND": {
        const l = evalAst(index, node.left);
        const r = evalAst(index, node.right);
        const out = new Map();
        for (const [docId, lData] of l.entries()) {
          const rData = r.get(docId);
          if (!rData) continue;
          out.set(docId, {
            spans: lData.spans.concat(rData.spans),
            score: lData.score + rData.score,
          });
        }
        return out;
      }
      case "OR": {
        const l = evalAst(index, node.left);
        const r = evalAst(index, node.right);
        const out = new Map(l);
        for (const [docId, rData] of r.entries()) {
          const existing = out.get(docId);
          if (existing) {
            existing.spans = existing.spans.concat(rData.spans);
            existing.score += rData.score;
          } else {
            out.set(docId, { spans: rData.spans.slice(), score: rData.score });
          }
        }
        return out;
      }
      case "NOT": {
        const excluded = evalAst(index, node.inner);
        const out = new Map();
        for (const docId of allDocIds(index)) {
          if (!excluded.has(docId)) {
            out.set(docId, { spans: [], score: 1 });
          }
        }
        return out;
      }
      case "PROX":
        return evalProx(
          node.op,
          node.dist,
          evalAst(index, node.left),
          evalAst(index, node.right)
        );
      default:
        return new Map();
    }
  }

  function collectQueryTerms(node, acc) {
    if (!node) return;
    if (node.type === "TERM") {
      const cleaned = node.value.replace(/^[*?]+|[*?]+$/g, "");
      if (cleaned) {
        foldTokenVariants(cleaned).forEach((v) => acc.add(v));
      }
      return;
    }
    if (node.type === "PHRASE") {
      tokenizeWords(node.value).forEach((w) =>
        foldTokenVariants(w).forEach((v) => acc.add(v))
      );
      return;
    }
    if (node.left) collectQueryTerms(node.left, acc);
    if (node.right) collectQueryTerms(node.right, acc);
  }

  function searchIndex(index, query, limit) {
    const trimmed = String(query || "").trim();
    if (!trimmed) return [];
    const ast = parseQuery(trimmed);
    if (!ast) return [];
    const matched = evalAst(index, ast);
    const docs = index.docs || [];
    const rows = [];
    for (const [docId, data] of matched.entries()) {
      const doc = docs[docId];
      if (!doc) continue;
      rows.push({
        id: doc.id,
        url: doc.url,
        title: doc.title,
        section: doc.section,
        snippet: doc.snippet || doc.text || "",
        score: data.score,
      });
    }
    rows.sort((a, b) => b.score - a.score || a.id - b.id);
    return typeof limit === "number" && limit > 0 ? rows.slice(0, limit) : rows;
  }

  function highlightArticleMatches(rootEl, terms) {
    if (!rootEl || !terms || !terms.length) return;
    const foldedSet = new Set(terms.map((t) => stripDiacritics(t)).filter(Boolean));
    if (!foldedSet.size) return;

    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    let current;
    while ((current = walker.nextNode())) {
      const parentTag = current.parentElement && current.parentElement.tagName;
      if (parentTag === "SCRIPT" || parentTag === "STYLE" || parentTag === "MARK") continue;
      nodes.push(current);
    }

    const ranges = [];
    const wordRe = /[\p{L}\p{N}]+/gu;
    for (const textNode of nodes) {
      const text = textNode.nodeValue || "";
      wordRe.lastIndex = 0;
      let match;
      while ((match = wordRe.exec(text)) !== null) {
        const variants = foldTokenVariants(match[0]);
        if (variants.some((v) => foldedSet.has(v))) {
          const r = document.createRange();
          r.setStart(textNode, match.index);
          r.setEnd(textNode, match.index + match[0].length);
          ranges.push({ node: textNode, start: match.index, end: match.index + match[0].length, range: r });
        }
      }
    }

    if (typeof window !== "undefined" && window.CSS && CSS.highlights && typeof Highlight !== "undefined") {
      CSS.highlights.set("doxtr-search-match", new Highlight(...ranges.map((r) => r.range)));
      return;
    }

    // Fallback when CSS Custom Highlight API is unavailable: replace text slices carefully in reverse order
    for (let i = ranges.length - 1; i >= 0; i--) {
      const item = ranges[i];
      const text = item.node.nodeValue || "";
      const before = document.createTextNode(text.slice(0, item.start));
      const mark = document.createElement("mark");
      mark.className = "doxtr-search-mark";
      mark.textContent = text.slice(item.start, item.end);
      const after = document.createTextNode(text.slice(item.end));
      const parent = item.node.parentNode;
      if (parent) {
        parent.insertBefore(before, item.node);
        parent.insertBefore(mark, item.node);
        parent.insertBefore(after, item.node);
        parent.removeChild(item.node);
      }
    }
  }

  async function loadSearchIndex() {
    if (typeof window !== "undefined" && window.__DOXTR_SEARCH_INDEX__) {
      return window.__DOXTR_SEARCH_INDEX__;
    }
    const rootAttr = document.documentElement.getAttribute("data-content_root") || "./";
    const url = rootAttr + "_static/doxtr-search-index.json";
    const resp = await fetch(url);
    if (!resp.ok) throw new Error("Failed to load search index");
    return await resp.json();
  }

  function addDialogDismissFallback(dialog) {
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    let startedOutside = false;
    dialog.addEventListener("pointerdown", (event) => {
      const rect = dialog.getBoundingClientRect();
      startedOutside =
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom;
    });
    dialog.addEventListener("pointerup", () => {
      if (startedOutside && dialog.open) dialog.close();
      startedOutside = false;
    });
  }

  function isComposingEvent(event) {
    return Boolean(event && (event.isComposing || event.keyCode === 229));
  }

  function getResultLinks(list) {
    return list ? Array.from(list.querySelectorAll("a")) : [];
  }

  function updateResultSelectionState(links, activeIndex) {
    links.forEach((link, i) => {
      if (i === activeIndex) {
        link.setAttribute("aria-selected", "true");
        link.setAttribute("tabindex", "0");
      } else {
        link.removeAttribute("aria-selected");
        link.setAttribute("tabindex", i === 0 && activeIndex < 0 ? "0" : "-1");
      }
    });
  }

  function setActiveResult(links, idx) {
    if (!links || !links.length) return null;
    const bounded = Math.max(0, Math.min(idx, links.length - 1));
    updateResultSelectionState(links, bounded);
    const target = links[bounded];
    if (target && typeof target.focus === "function") target.focus();
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "nearest" });
    }
    return target;
  }

  function resolveResultLink(links, target) {
    if (!target) return -1;
    const anchor = typeof target.closest === "function" ? target.closest("a") : target;
    return links.indexOf(anchor || target);
  }

  function attachSearchKeyboardNavigation(input, list, options) {
    if (!input || !list) return;
    const opts = options || {};

    input.addEventListener("keydown", (event) => {
      if (isComposingEvent(event)) return;
      const links = getResultLinks(list);
      if (event.key === "Tab" && !event.shiftKey) {
        if (links.length) {
          event.preventDefault();
          setActiveResult(links, 0);
        }
        return;
      }
      if (event.key === "ArrowDown" && links.length) {
        event.preventDefault();
        setActiveResult(links, 0);
        return;
      }
      if (event.key === "ArrowUp" && links.length) {
        event.preventDefault();
        setActiveResult(links, links.length - 1);
      }
    });

    input.addEventListener("focus", () => {
      updateResultSelectionState(getResultLinks(list), -1);
    });

    list.addEventListener("focusin", (event) => {
      const links = getResultLinks(list);
      const idx = resolveResultLink(links, event.target);
      if (idx >= 0) updateResultSelectionState(links, idx);
    });

    list.addEventListener("keydown", (event) => {
      if (isComposingEvent(event)) return;
      const links = getResultLinks(list);
      if (!links.length) return;
      const idx = resolveResultLink(links, event.target);
      if (idx < 0) return;

      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveResult(links, (idx + 1) % links.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveResult(links, (idx - 1 + links.length) % links.length);
      } else if (event.key === "Home") {
        event.preventDefault();
        setActiveResult(links, 0);
      } else if (event.key === "End") {
        event.preventDefault();
        setActiveResult(links, links.length - 1);
      } else if (event.key === "Tab" && event.shiftKey) {
        event.preventDefault();
        if (typeof input.focus === "function") input.focus();
      }
    });

    if (typeof opts.onNavigate === "function") {
      list.addEventListener("click", (event) => {
        const links = getResultLinks(list);
        if (resolveResultLink(links, event.target) >= 0) {
          opts.onNavigate();
        }
      });
    }
  }

  function isPrimarySearchShortcut(event, inEditable) {
    if (!event || event.defaultPrevented || event.isComposing || event.keyCode === 229) {
      return false;
    }
    const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
    if (key === "/" && !inEditable && !event.ctrlKey && !event.metaKey && !event.altKey) {
      return true;
    }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && key === "k") {
      return true;
    }
    return false;
  }

  function initBrowserSearchUi() {
    if (typeof document === "undefined") return;
    const modal = document.getElementById("doxtr-search-modal");
    const openBtn = document.querySelector("[data-doxtr-open-search]");
    const closeBtn = document.querySelector("[data-doxtr-close-search]");
    let cachedIndexPromise = null;

    function getIndex() {
      if (!cachedIndexPromise) {
        cachedIndexPromise = loadSearchIndex();
      }
      return cachedIndexPromise;
    }

    function openModal() {
      if (!modal || modal.open) return;
      modal.showModal();
      const input = modal.querySelector("[data-doxtr-search-input]");
      if (input) input.focus();
      getIndex().catch(() => {});
    }

    if (modal) addDialogDismissFallback(modal);
    if (openBtn) openBtn.addEventListener("click", openModal);
    if (closeBtn && modal) closeBtn.addEventListener("click", () => modal.close());

    document.addEventListener("keydown", (event) => {
      const target = event.target;
      const inEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (isPrimarySearchShortcut(event, inEditable)) {
        event.preventDefault();
        openModal();
      }
    });

    async function renderSearchSurface(surface) {
      const input = document.querySelector(`[data-doxtr-search-input="${surface}"]`);
      const stats = document.querySelector(`[data-doxtr-search-stats="${surface}"]`);
      const list = document.querySelector(`[data-doxtr-search-results="${surface}"]`);
      if (!input || !stats || !list) return;

      const rootAttr = document.documentElement.getAttribute("data-content_root") || "./";
      const query = input.value || "";
      list.innerHTML = "";
      if (!query.trim()) {
        stats.textContent = "";
        return;
      }
      try {
        const index = await getIndex();
        const results = searchIndex(index, query, 25);
        stats.textContent = `${results.length} matching section${results.length === 1 ? "" : "s"}`;
        for (let idx = 0; idx < results.length; idx += 1) {
          const row = results[idx];
          const li = document.createElement("li");
          li.className = "doxtr-search-result-item";
          const a = document.createElement("a");
          a.setAttribute("tabindex", idx === 0 ? "0" : "-1");
          const sep = row.url.includes("#") ? row.url.split("#") : [row.url, ""];
          const encodedQ = encodeURIComponent(query.trim());
          a.href = rootAttr + sep[0] + `?q=${encodedQ}` + (sep[1] ? `#${sep[1]}` : "");

          const titleEl = document.createElement("span");
          titleEl.className = "doxtr-search-result-title";
          titleEl.textContent = row.title;

          const secEl = document.createElement("span");
          secEl.className = "doxtr-search-result-section";
          secEl.textContent = row.section;

          const snipEl = document.createElement("span");
          snipEl.className = "doxtr-search-result-snippet";
          snipEl.textContent = row.snippet;

          a.appendChild(titleEl);
          if (row.section && row.section !== row.title) a.appendChild(secEl);
          if (row.snippet) a.appendChild(snipEl);
          li.appendChild(a);
          list.appendChild(li);
        }
      } catch (err) {
        stats.textContent = "Search index unavailable.";
      }
    }

    document.querySelectorAll("[data-doxtr-search-form]").forEach((form) => {
      const surface = form.getAttribute("data-doxtr-search-form");
      const input = form.querySelector("[data-doxtr-search-input]");
      const list = document.querySelector(`[data-doxtr-search-results="${surface}"]`);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        renderSearchSurface(surface);
      });
      if (input) {
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter" && isComposingEvent(event)) {
            return;
          }
        });
        input.addEventListener("input", () => renderSearchSurface(surface));
        attachSearchKeyboardNavigation(input, list, {
          onNavigate: () => {
            if (surface === "modal" && modal && modal.open) {
              modal.close();
            }
          },
        });
      }
    });

    // Apply page highlights if navigated here with ?q=...
    const params = new URLSearchParams(window.location.search || "");
    const qParam = params.get("q");
    if (qParam) {
      const pageInput = document.querySelector('[data-doxtr-search-input="page"]');
      if (pageInput) {
        pageInput.value = qParam;
        renderSearchSurface("page");
      }
      const terms = new Set();
      collectQueryTerms(parseQuery(qParam), terms);
      const article = document.querySelector(".doxtr-article");
      if (article && terms.size) {
        highlightArticleMatches(article, Array.from(terms));
      }
    }
  }

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", initBrowserSearchUi);
  }

  return {
    stripDiacritics,
    expandUmlauts,
    foldTokenVariants,
    tokenizeWords,
    tokenizeQuery,
    parseQuery,
    searchIndex,
    highlightArticleMatches,
    attachSearchKeyboardNavigation,
    isPrimarySearchShortcut,
  };
});
