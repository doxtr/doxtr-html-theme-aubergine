import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const DoxtrSearch = require("../doxtr_html_theme_aubergine/static/doxtr-search.js");

function makeTestIndex() {
  const rawDocs = [
    {
      id: 0,
      url: "royals.html#konig",
      title: "European Heritage",
      section: "Der König von Bayern",
      text: "Ein Besuch beim König in der Schlossstraße und ein Café am Markt.",
    },
    {
      id: 1,
      url: "brewing.html#tradition",
      title: "Brewing Traditions",
      section: "Wheat Beer",
      text: "Wheat beer brewed fresh across southern Germany every autumn season.",
    },
    {
      id: 2,
      url: "brewing.html#distant",
      title: "Global Trade",
      section: "Exports",
      text: "Craft beer involves malt hops yeast water filtration bottling shipping logistics across northern Germany.",
    },
    {
      id: 3,
      url: "theming.html#tokens",
      title: "Theming Architecture",
      section: "Dark Mode Tokens",
      text: "Aubergine supports black blue orange violet light and dark schemes.",
    },
  ];

  const postings = {};
  const record = (term, docId, mask, pos) => {
    if (!postings[term]) postings[term] = [];
    let row = postings[term].find((r) => r[0] === docId);
    if (!row) {
      row = [docId, mask, [pos]];
      postings[term].push(row);
    } else {
      row[1] |= mask;
      if (!row[2].includes(pos)) row[2].push(pos);
    }
  };

  for (const doc of rawDocs) {
    let pos = 0;
    for (const w of DoxtrSearch.tokenizeWords(doc.title)) {
      for (const v of DoxtrSearch.foldTokenVariants(w)) record(v, doc.id, 1, pos);
      pos += 1;
    }
    pos += 100;
    for (const w of DoxtrSearch.tokenizeWords(doc.section)) {
      for (const v of DoxtrSearch.foldTokenVariants(w)) record(v, doc.id, 6, pos);
      pos += 1;
    }
    for (const w of DoxtrSearch.tokenizeWords(doc.text)) {
      for (const v of DoxtrSearch.foldTokenVariants(w)) record(v, doc.id, 4, pos);
      pos += 1;
    }
    doc.snippet = doc.text;
  }

  return { version: 1, docs: rawDocs, postings };
}

test("German umlaut and diacritic orthography folding matches konig, koenig, strasse, cafe", () => {
  const index = makeTestIndex();

  assert.deepEqual(DoxtrSearch.searchIndex(index, "konig").map((r) => r.id), [0]);
  assert.deepEqual(DoxtrSearch.searchIndex(index, "koenig").map((r) => r.id), [0]);
  assert.deepEqual(DoxtrSearch.searchIndex(index, "König").map((r) => r.id), [0]);
  assert.deepEqual(DoxtrSearch.searchIndex(index, "schlossstrasse").map((r) => r.id), [0]);
  assert.deepEqual(DoxtrSearch.searchIndex(index, "cafe").map((r) => r.id), [0]);
});

test("DevonTHINK NEAR/n, BEFORE/n, AFTER/n proximity operators", () => {
  const index = makeTestIndex();

  // Doc 1 has "beer brewed fresh across southern Germany" (distance = 5)
  // Doc 2 has 9 words between "beer" and "Germany" -> excluded by NEAR/5
  const near5 = DoxtrSearch.searchIndex(index, "beer NEAR/5 Germany").map((r) => r.id);
  assert.deepEqual(near5, [1]);

  const near12 = DoxtrSearch.searchIndex(index, "beer NEAR/12 Germany").map((r) => r.id);
  assert.deepEqual(near12.sort(), [1, 2]);

  const before5 = DoxtrSearch.searchIndex(index, "beer BEFORE/5 Germany").map((r) => r.id);
  assert.deepEqual(before5, [1]);

  const after5 = DoxtrSearch.searchIndex(index, "Germany AFTER/5 beer").map((r) => r.id);
  assert.deepEqual(after5, [1]);

  const wrongOrder = DoxtrSearch.searchIndex(index, "Germany BEFORE/5 beer");
  assert.deepEqual(wrongOrder, []);
});

test("Boolean, phrases, wildcards, field prefixes, grouping, and empty input", () => {
  const index = makeTestIndex();

  assert.deepEqual(
    DoxtrSearch.searchIndex(index, '"black blue orange violet"').map((r) => r.id),
    [3]
  );
  assert.deepEqual(
    DoxtrSearch.searchIndex(index, "beer AND southern -shipping").map((r) => r.id),
    [1]
  );
  assert.deepEqual(
    DoxtrSearch.searchIndex(index, "title:Theming OR heading:Exports").map((r) => r.id).sort(),
    [2, 3]
  );
  assert.deepEqual(
    DoxtrSearch.searchIndex(index, "brew* AND (Germany OR Austria)").map((r) => r.id),
    [1]
  );
  assert.deepEqual(DoxtrSearch.searchIndex(index, "   "), []);
  assert.deepEqual(DoxtrSearch.searchIndex(index, "AND () NOT"), []);
});

function createMockControl(tagName, state) {
  const listeners = {};
  const attrs = {};
  const el = {
    tagName,
    children: [],
    listeners,
    attrs,
    scrollCalls: [],
    setAttribute(k, v) {
      attrs[k] = String(v);
    },
    getAttribute(k) {
      return k in attrs ? attrs[k] : null;
    },
    removeAttribute(k) {
      delete attrs[k];
    },
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    dispatch(type, event = {}, _sharedEv = null) {
      const ev = _sharedEv || {
        type,
        target: this,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...event,
      };
      for (const fn of listeners[type] || []) {
        fn(ev);
      }
      if ((type === "focusin" || type === "keydown" || type === "click") && this.parentNode) {
        this.parentNode.dispatch(type, event, ev);
      }
      return ev;
    },
    focus() {
      state.active = this;
      this.dispatch("focusin", { target: this });
    },
    scrollIntoView(opts) {
      this.scrollCalls.push(opts);
    },
    closest(selector) {
      if (selector.toUpperCase() === this.tagName) return this;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === "a") return this.children.slice();
      return [];
    },
  };
  return el;
}

test("Keyboard navigation skips Search button on Tab and navigates results with arrow keys", () => {
  const state = { active: null };
  const input = createMockControl("INPUT", state);
  const list = createMockControl("OL", state);
  const links = [0, 1, 2].map(() => {
    const a = createMockControl("A", state);
    a.setAttribute("tabindex", "-1");
    a.parentNode = list;
    list.children.push(a);
    return a;
  });
  links[0].setAttribute("tabindex", "0");

  let navigated = 0;
  DoxtrSearch.attachSearchKeyboardNavigation(input, list, {
    onNavigate: () => {
      navigated += 1;
    },
  });

  // Tab from search input jumps straight to result 0
  const tabEv = input.dispatch("keydown", { key: "Tab", shiftKey: false });
  assert.equal(tabEv.defaultPrevented, true);
  assert.equal(state.active, links[0]);
  assert.equal(links[0].getAttribute("aria-selected"), "true");
  assert.equal(links[0].getAttribute("tabindex"), "0");
  assert.equal(links[1].getAttribute("tabindex"), "-1");

  // ArrowDown cycles forward and wraps 0 -> 1 -> 2 -> 0
  let ev = links[0].dispatch("keydown", { key: "ArrowDown" });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(state.active, links[1]);
  assert.equal(links[1].getAttribute("aria-selected"), "true");
  assert.equal(links[0].getAttribute("aria-selected"), null);

  links[1].dispatch("keydown", { key: "ArrowDown" });
  assert.equal(state.active, links[2]);
  links[2].dispatch("keydown", { key: "ArrowDown" });
  assert.equal(state.active, links[0]);

  // ArrowUp cycles backward and wraps 0 -> 2 -> 1
  ev = links[0].dispatch("keydown", { key: "ArrowUp" });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(state.active, links[2]);
  links[2].dispatch("keydown", { key: "ArrowUp" });
  assert.equal(state.active, links[1]);

  // End and Home jump to last and first result
  links[1].dispatch("keydown", { key: "End" });
  assert.equal(state.active, links[2]);
  links[2].dispatch("keydown", { key: "Home" });
  assert.equal(state.active, links[0]);

  // Shift+Tab from a result returns directly to the search input
  ev = links[0].dispatch("keydown", { key: "Tab", shiftKey: true });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(state.active, input);

  // Focusing input clears aria-selected while keeping roving tabindex="0" on first result
  input.dispatch("focus");
  assert.equal(links[0].getAttribute("aria-selected"), null);
  assert.equal(links[0].getAttribute("tabindex"), "0");

  // ArrowDown/ArrowUp from input jump to first/last result
  input.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(state.active, links[0]);
  input.dispatch("keydown", { key: "ArrowUp" });
  assert.equal(state.active, links[2]);

  // IME composition does not hijack Tab/arrows
  const imeEv = input.dispatch("keydown", { key: "Tab", isComposing: true });
  assert.equal(imeEv.defaultPrevented, false);

  // Clicking result fires navigation callback
  links[1].dispatch("click");
  assert.equal(navigated, 1);

  // Empty results list allows normal Tab progression
  list.children.length = 0;
  const emptyTab = input.dispatch("keydown", { key: "Tab", shiftKey: false });
  assert.equal(emptyTab.defaultPrevented, false);
});

test("isPrimarySearchShortcut opens on Cmd/Ctrl+K or /, never on Cmd/Ctrl+Shift+K", () => {
  assert.equal(
    DoxtrSearch.isPrimarySearchShortcut({ metaKey: true, shiftKey: false, key: "k" }, false),
    true
  );
  assert.equal(
    DoxtrSearch.isPrimarySearchShortcut({ ctrlKey: true, shiftKey: false, key: "K" }, true),
    true
  );
  assert.equal(
    DoxtrSearch.isPrimarySearchShortcut({ key: "/" }, false),
    true
  );
  assert.equal(
    DoxtrSearch.isPrimarySearchShortcut({ key: "/" }, true),
    false
  );
  // Cmd-Shift-K / Ctrl-Shift-K belong to bookmark search (doxtr-xlink), never site search modal
  assert.equal(
    DoxtrSearch.isPrimarySearchShortcut({ metaKey: true, shiftKey: true, key: "K" }, false),
    false
  );
  assert.equal(
    DoxtrSearch.isPrimarySearchShortcut({ ctrlKey: true, shiftKey: true, key: "k" }, false),
    false
  );
  assert.equal(
    DoxtrSearch.isPrimarySearchShortcut({ metaKey: true, altKey: true, key: "k" }, false),
    false
  );
  assert.equal(
    DoxtrSearch.isPrimarySearchShortcut({ metaKey: true, key: "k", defaultPrevented: true }, false),
    false
  );
});
