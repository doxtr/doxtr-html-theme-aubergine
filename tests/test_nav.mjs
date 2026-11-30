import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const DoxtrNav = require("../doxtr_html_theme_aubergine/static/doxtr-nav.js");

test("computeVisibleNavCount calculates exact visible count and folds overflowing items in order", () => {
  // All items fit comfortably -> no More button reserved
  assert.equal(DoxtrNav.computeVisibleNavCount(500, 60, [90, 110, 95], 70, 4), 3);

  // Exact fit without More button (60 + 4+90 + 4+110 + 4+95 = 367)
  assert.equal(DoxtrNav.computeVisibleNavCount(367, 60, [90, 110, 95], 70, 4), 3);

  // 1px too narrow -> More button (70 + 4 gap) must be reserved, budget = 366 - 74 = 292 -> fits Home + 2 items (60+4+90+4+110 = 268)
  assert.equal(DoxtrNav.computeVisibleNavCount(366, 60, [90, 110, 95], 70, 4), 2);

  // Even narrower -> budget = 250 - 74 = 176 -> fits Home + 1 item (60+4+90 = 154)
  assert.equal(DoxtrNav.computeVisibleNavCount(250, 60, [90, 110, 95], 70, 4), 1);

  // Huge first item -> folds all items into More menu while keeping Home visible
  assert.equal(DoxtrNav.computeVisibleNavCount(160, 60, [140, 80], 70, 4), 0);

  // Empty list -> 0
  assert.equal(DoxtrNav.computeVisibleNavCount(500, 60, [], 70, 4), 0);
});

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) set.delete(c);
        else set.add(c);
      } else if (force) {
        set.add(c);
      } else {
        set.delete(c);
      }
    },
    contains: (c) => set.has(c),
  };
}

function makeNode(id, attrs = {}, classes = [], focusState = { current: null }) {
  const listeners = {};
  const el = {
    id,
    attrs: { ...attrs },
    children: [],
    parentNode: null,
    style: {},
    hidden: Boolean(attrs.hidden),
    classList: makeClassList(classes),
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    removeAttribute(k) {
      delete this.attrs[k];
    },
    appendChild(child) {
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    closest(selector) {
      let cur = this;
      while (cur) {
        if (selector === "a" && cur.id && cur.id.startsWith("item-") || cur.id === "home") return cur;
        if (
          selector === "[data-doxtr-top-nav-item]" &&
          Object.prototype.hasOwnProperty.call(cur.attrs, "data-doxtr-top-nav-item")
        ) {
          return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
    querySelectorAll(selector) {
      const results = [];
      const attrName = selector.startsWith("[") && selector.endsWith("]") ? selector.slice(1, -1) : null;
      const clsName = selector.startsWith(".") ? selector.slice(1) : null;
      const walk = (node) => {
        for (const child of node.children) {
          const matched =
            (attrName && Object.prototype.hasOwnProperty.call(child.attrs, attrName)) ||
            (clsName && child.classList.contains(clsName));
          if (matched) results.push(child);
          walk(child);
        }
      };
      walk(this);
      return results;
    },
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    focus() {
      focusState.current = this;
    },
    dispatch(type, extra = {}) {
      const ev = {
        type,
        target: this,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {},
        ...extra,
      };
      for (const fn of listeners[type] || []) fn(ev);
      return ev;
    },
  };
  return el;
}

test("attachTopNavOverflow moves overflowing links into accessible menu and expands on wider viewport", () => {
  const focusState = { current: null };
  const doc = makeNode("doc", {}, [], focusState);
  const outsideEl = makeNode("outside", {}, [], focusState);
  doc.appendChild(outsideEl);

  const navEl = makeNode("nav", { "data-doxtr-top-nav": "" }, ["doxtr-top-links"], focusState);
  const listEl = makeNode("list", { "data-doxtr-top-nav-list": "" }, ["doxtr-top-links-list"], focusState);
  const homeEl = makeNode("home", {}, ["doxtr-top-nav-home"], focusState);
  listEl.appendChild(homeEl);

  const itemDefs = [
    { id: "item-0", active: false, width: 100 },
    { id: "item-1", active: false, width: 100 },
    { id: "item-2", active: true, width: 120 },
    { id: "item-3", active: false, width: 90 },
  ];
  const itemNodes = itemDefs.map((def) => {
    const attrs = { "data-doxtr-top-nav-item": "" };
    if (def.active) attrs["data-active"] = "true";
    const node = makeNode(
      def.id,
      attrs,
      def.active ? ["doxtr-top-nav-item", "is-active"] : ["doxtr-top-nav-item"],
      focusState
    );
    listEl.appendChild(node);
    return node;
  });

  const moreWrap = makeNode("more-wrap", { "data-doxtr-top-nav-more": "", hidden: true }, [], focusState);
  const moreBtn = makeNode(
    "more-btn",
    { "data-doxtr-top-nav-more-btn": "", "aria-expanded": "false" },
    ["doxtr-top-nav-more-btn"],
    focusState
  );
  const dropdownEl = makeNode(
    "dropdown",
    { "data-doxtr-top-nav-dropdown": "", hidden: true },
    ["doxtr-top-nav-dropdown"],
    focusState
  );
  moreWrap.appendChild(moreBtn);
  moreWrap.appendChild(dropdownEl);
  navEl.appendChild(listEl);
  navEl.appendChild(moreWrap);
  doc.appendChild(navEl);

  const widthState = { nav: 340, home: 60, more: 72 };
  const widthMap = new Map([
    [navEl, () => widthState.nav],
    [homeEl, () => widthState.home],
    [moreWrap, () => widthState.more],
    [itemNodes[0], () => itemDefs[0].width],
    [itemNodes[1], () => itemDefs[1].width],
    [itemNodes[2], () => itemDefs[2].width],
    [itemNodes[3], () => itemDefs[3].width],
  ]);

  const controller = DoxtrNav.attachTopNavOverflow(navEl, {
    document: doc,
    window: { addEventListener() {}, removeEventListener() {} },
    measureWidth: (el) => (widthMap.get(el) ? widthMap.get(el)() : 0),
    readGap: () => 4,
  });

  // At 340px, budget = 340 - 72 - 4 = 264 -> fits Home (60) + item0 (100) + item1 (100) = 268? No!
  // 60 + 4 + 100 = 164 <= 264 -> item0 fits! Next +104 = 268 > 264 -> stops at 1 visible item!
  assert.deepEqual(
    listEl.children.map((c) => c.id),
    ["home", "item-0"]
  );
  assert.deepEqual(
    dropdownEl.children.map((c) => c.id),
    ["item-1", "item-2", "item-3"]
  );
  assert.equal(moreWrap.hidden, false);
  assert.equal(dropdownEl.hidden, true);
  assert.equal(moreBtn.classList.contains("has-active"), true);
  assert.equal(itemNodes[2].getAttribute("role"), "menuitem");

  // Keyboard: ArrowDown on More opens menu and focuses first overflow item (item-1)
  moreBtn.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(dropdownEl.hidden, false);
  assert.equal(moreBtn.getAttribute("aria-expanded"), "true");
  assert.equal(focusState.current, itemNodes[1]);

  // ArrowDown / ArrowUp / End / Home inside menu
  dropdownEl.dispatch("keydown", { key: "ArrowDown", target: itemNodes[1] });
  assert.equal(focusState.current, itemNodes[2]);
  dropdownEl.dispatch("keydown", { key: "End", target: itemNodes[2] });
  assert.equal(focusState.current, itemNodes[3]);
  dropdownEl.dispatch("keydown", { key: "Home", target: itemNodes[3] });
  assert.equal(focusState.current, itemNodes[1]);
  dropdownEl.dispatch("keydown", { key: "ArrowUp", target: itemNodes[1] });
  assert.equal(focusState.current, itemNodes[3]);

  // Escape closes menu and returns focus to More button
  dropdownEl.dispatch("keydown", { key: "Escape", target: itemNodes[3] });
  assert.equal(dropdownEl.hidden, true);
  assert.equal(moreBtn.getAttribute("aria-expanded"), "false");
  assert.equal(focusState.current, moreBtn);

  // Clicking More opens it; clicking outside closes it
  moreBtn.dispatch("click");
  assert.equal(dropdownEl.hidden, false);
  doc.dispatch("click", { target: outsideEl });
  assert.equal(dropdownEl.hidden, true);

  // Widening container restores all items inline and hides More button
  widthState.nav = 700;
  controller.update();
  assert.deepEqual(
    listEl.children.map((c) => c.id),
    ["home", "item-0", "item-1", "item-2", "item-3"]
  );
  assert.equal(dropdownEl.children.length, 0);
  assert.equal(moreWrap.hidden, true);
  assert.equal(moreBtn.classList.contains("has-active"), false);
  assert.equal(itemNodes[2].getAttribute("role"), null);
});

test("normalizeExpandMode and extractInPageFragment handle aliases and singlehtml fragments", () => {
  assert.equal(DoxtrNav.normalizeExpandMode(undefined), "current");
  assert.equal(DoxtrNav.normalizeExpandMode("CURRENT"), "current");
  assert.equal(DoxtrNav.normalizeExpandMode("compact"), "current");
  assert.equal(DoxtrNav.normalizeExpandMode("current_subtree"), "current_subtree");
  assert.equal(DoxtrNav.normalizeExpandMode("current-subtree"), "current_subtree");
  assert.equal(DoxtrNav.normalizeExpandMode("subtree"), "current_subtree");
  assert.equal(DoxtrNav.normalizeExpandMode("all"), "all");
  assert.equal(DoxtrNav.normalizeExpandMode("full"), "all");
  assert.equal(DoxtrNav.normalizeExpandMode(true), "all");
  assert.equal(DoxtrNav.normalizeExpandMode("unknown-mode"), "current");

  assert.equal(DoxtrNav.extractInPageFragment("#sec-1-1", "/part_a/ch1.html"), "sec-1-1");
  assert.equal(
    DoxtrNav.extractInPageFragment("ch1.html#sec-1-1", "/part_a/ch1.html"),
    "sec-1-1"
  );
  assert.equal(
    DoxtrNav.extractInPageFragment("#document-part_a/ch1#sec-1-1", "/index.html"),
    "sec-1-1"
  );
  assert.equal(
    DoxtrNav.extractInPageFragment("index.html#document-part_b/index", "/index.html"),
    "document-part_b/index"
  );
  assert.equal(DoxtrNav.extractInPageFragment("#", "/part_a/ch1.html"), null);
  assert.equal(DoxtrNav.extractInPageFragment("ch2.html#sec-2-1", "/part_a/ch1.html"), null);
  assert.equal(
    DoxtrNav.extractInPageFragment("https://external.example/page.html#x", "/part_a/ch1.html"),
    null
  );
});

test("findActiveHeadingId and computeSidebarScrollTop track viewport position without jitter", () => {
  const headings = [
    { id: "sec-1-1", top: 150 },
    { id: "sub-1-1-1", top: 380 },
    { id: "sec-1-2", top: 720 },
  ];
  assert.equal(DoxtrNav.findActiveHeadingId(headings, 100, false), null);

  headings[0].top = 80;
  assert.equal(DoxtrNav.findActiveHeadingId(headings, 100, false), "sec-1-1");

  headings[0].top = -180;
  headings[1].top = 40;
  assert.equal(DoxtrNav.findActiveHeadingId(headings, 100, false), "sub-1-1-1");

  // Reached page bottom selects last heading
  assert.equal(DoxtrNav.findActiveHeadingId(headings, 100, true), "sec-1-2");

  // Sidebar scroll calculation
  const containerRect = { top: 100, bottom: 500, height: 400 };
  assert.equal(
    DoxtrNav.computeSidebarScrollTop(containerRect, { top: 200, bottom: 230, height: 30 }, 120),
    null
  );
  assert.equal(
    DoxtrNav.computeSidebarScrollTop(containerRect, { top: 620, bottom: 650, height: 30 }, 120),
    318
  );
  assert.equal(
    DoxtrNav.computeSidebarScrollTop(
      containerRect,
      { top: 700, bottom: 730, height: 30 },
      120,
      { center: true }
    ),
    535
  );
});

test("computeExpandedBranches enforces current, current_subtree, and all expansion policies", () => {
  // Part A -> Chapter 1 (current page) -> Sec 1.1 -> Sub 1.1.1, Sec 1.2 -> Sub 1.2.1;
  //        -> Chapter 2 -> Sec 2.1; Part B -> Chapter 3
  const nodes = [
    { id: "part-a", parentId: null, hasChildren: true },
    { id: "ch1", parentId: "part-a", hasChildren: true },
    { id: "sec-1-1", parentId: "ch1", hasChildren: true },
    { id: "sub-1-1-1", parentId: "sec-1-1", hasChildren: false },
    { id: "sec-1-2", parentId: "ch1", hasChildren: true },
    { id: "sub-1-2-1", parentId: "sec-1-2", hasChildren: false },
    { id: "ch2", parentId: "part-a", hasChildren: true },
    { id: "sec-2-1", parentId: "ch2", hasChildren: false },
    { id: "part-b", parentId: null, hasChildren: true },
    { id: "ch3", parentId: "part-b", hasChildren: false },
  ];

  // Mode "current": top of Chapter 1 expands only Part A + Chapter 1
  assert.deepEqual(
    [...DoxtrNav.computeExpandedBranches(nodes, "current", "ch1", "ch1")].sort(),
    ["ch1", "part-a"]
  );
  // Scrolling to Sec 1.1 expands Sec 1.1 while keeping Sec 1.2, Ch 2, Part B collapsed
  assert.deepEqual(
    [...DoxtrNav.computeExpandedBranches(nodes, "current", "ch1", "sec-1-1")].sort(),
    ["ch1", "part-a", "sec-1-1"]
  );
  // Scrolling further to Sec 1.2 compacts Sec 1.1 and expands Sec 1.2
  assert.deepEqual(
    [...DoxtrNav.computeExpandedBranches(nodes, "current", "ch1", "sec-1-2")].sort(),
    ["ch1", "part-a", "sec-1-2"]
  );

  // Mode "current_subtree": expands Part A (ancestor) + ALL expandable descendants under Chapter 1
  assert.deepEqual(
    [...DoxtrNav.computeExpandedBranches(nodes, "current_subtree", "ch1", "sec-1-1")].sort(),
    ["ch1", "part-a", "sec-1-1", "sec-1-2"]
  );

  // Mode "all": expands every parent branch in the entire tree
  assert.deepEqual(
    [...DoxtrNav.computeExpandedBranches(nodes, "all", "ch1", "ch1")].sort(),
    ["ch1", "ch2", "part-a", "part-b", "sec-1-1", "sec-1-2"]
  );
});

function makeSidebarNode(tagName, attrs = {}, classes = [], extra = {}) {
  const listeners = {};
  const dataset = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("data-")) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      dataset[camel] = String(v);
    }
  }
  const el = {
    tagName: String(tagName).toUpperCase(),
    attrs: { ...attrs },
    dataset,
    children: [],
    parentNode: null,
    style: {},
    textContent: extra.textContent || "",
    scrollTop: extra.scrollTop || 0,
    classList: makeClassList(classes),
    set className(val) {
      el.classList = makeClassList(String(val || "").split(/\s+/).filter(Boolean));
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k.startsWith("data-")) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = String(v);
      }
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    hasAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k);
    },
    removeAttribute(k) {
      delete this.attrs[k];
    },
    appendChild(child) {
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(newNode, refNode) {
      const idx = this.children.indexOf(refNode);
      if (newNode.parentNode) {
        const oldIdx = newNode.parentNode.children.indexOf(newNode);
        if (oldIdx >= 0) newNode.parentNode.children.splice(oldIdx, 1);
      }
      newNode.parentNode = this;
      if (idx >= 0) this.children.splice(idx, 0, newNode);
      else this.children.push(newNode);
      return newNode;
    },
    closest(selector) {
      const sels = selector.split(",").map((s) => s.trim());
      let cur = this;
      while (cur) {
        for (const s of sels) {
          if (s.startsWith(".") && cur.classList.contains(s.slice(1))) return cur;
          if (s.startsWith("#") && cur.attrs.id === s.slice(1)) return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
    querySelectorAll(selector) {
      const res = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (
            (selector.startsWith("[") && selector.endsWith("]") && c.hasAttribute(selector.slice(1, -1))) ||
            (selector.startsWith(".") && c.classList.contains(selector.slice(1))) ||
            c.tagName === selector.toUpperCase()
          ) {
            res.push(c);
          }
          walk(c);
        }
      };
      walk(this);
      return res;
    },
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    dispatch(type, evExtra = {}) {
      const ev = {
        type,
        target: this,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {},
        ...evExtra,
      };
      for (const fn of listeners[type] || []) fn(ev);
      return ev;
    },
    getBoundingClientRect() {
      return typeof extra.rect === "function"
        ? extra.rect()
        : extra.rect || { top: 0, bottom: 30, height: 30 };
    },
  };
  return el;
}

function buildSampleSidebarTree(expandMode, linkTops) {
  const winListeners = {};
  const fakeWindow = {
    location: { pathname: "/part_a/ch1.html", origin: "https://docs.local", hash: "" },
    scrollY: 0,
    innerHeight: 800,
    addEventListener(type, fn) {
      (winListeners[type] = winListeners[type] || []).push(fn);
    },
    removeEventListener() {},
    requestAnimationFrame: (fn) => {
      fn();
      return 1;
    },
    cancelAnimationFrame() {},
    dispatch(type) {
      for (const fn of winListeners[type] || []) fn({});
    },
  };

  const doc = makeSidebarNode("document");
  doc.documentElement = { scrollHeight: 3000 };
  doc.createElement = (tag) => makeSidebarNode(tag);
  const headingTargets = new Map();
  doc.getElementById = (id) => headingTargets.get(id) || null;

  const headingY = { "sec-1-1": 320, "sub-1-1-1": 520, "sec-1-2": 900 };
  for (const id of Object.keys(headingY)) {
    headingTargets.set(
      id,
      makeSidebarNode("section", { id }, [], {
        rect: () => ({ top: headingY[id], bottom: headingY[id] + 100, height: 100 }),
      })
    );
  }

  const headerEl = makeSidebarNode("header", {}, ["doxtr-header"], {
    rect: { top: 0, bottom: 60, height: 60 },
  });
  doc.appendChild(headerEl);

  const sidebarInner = makeSidebarNode("div", {}, ["doxtr-sidebar-inner"], {
    rect: { top: 80, bottom: 380, height: 300 },
    scrollTop: 0,
  });
  const navEl = makeSidebarNode("nav", { "data-doxtr-sidebar-nav": "", "data-nav-expand": expandMode }, [
    "doxtr-nav",
  ]);
  const rootUl = makeSidebarNode("ul", {}, ["current"]);

  // Part A (ancestor) -> Ch 1 (page current) -> Sec 1.1 -> Sub 1.1.1, Sec 1.2
  const partALi = makeSidebarNode("li", {}, ["toctree-l1", "current"]);
  const partALink = makeSidebarNode("a", { href: "index.html" }, [], {
    textContent: "Part A",
    rect: () => ({ top: 100, bottom: 128, height: 28 }),
  });
  const partAUl = makeSidebarNode("ul", {}, ["current"]);

  const ch1Li = makeSidebarNode("li", {}, ["toctree-l2", "current"]);
  const ch1Link = makeSidebarNode("a", { href: "#" }, ["current"], {
    textContent: "Chapter 1",
    rect: () => ({ top: linkTops.ch1 ?? 460, bottom: (linkTops.ch1 ?? 460) + 28, height: 28 }),
  });
  const ch1Ul = makeSidebarNode("ul");

  const sec11Li = makeSidebarNode("li", {}, ["toctree-l3"]);
  const sec11Link = makeSidebarNode("a", { href: "#sec-1-1" }, [], {
    textContent: "Sec 1.1",
    rect: () => ({ top: linkTops.sec11 ?? 500, bottom: (linkTops.sec11 ?? 500) + 28, height: 28 }),
  });
  const sec11Ul = makeSidebarNode("ul");
  const sub111Li = makeSidebarNode("li", {}, ["toctree-l4"]);
  const sub111Link = makeSidebarNode("a", { href: "#sub-1-1-1" }, [], { textContent: "Sub 1.1.1" });
  sub111Li.appendChild(sub111Link);
  sec11Ul.appendChild(sub111Li);
  sec11Li.appendChild(sec11Link);
  sec11Li.appendChild(sec11Ul);

  const sec12Li = makeSidebarNode("li", {}, ["toctree-l3"]);
  const sec12Link = makeSidebarNode("a", { href: "#sec-1-2" }, [], { textContent: "Sec 1.2" });
  const sec12Ul = makeSidebarNode("ul");
  const sub121Li = makeSidebarNode("li", {}, ["toctree-l4"]);
  const sub121Link = makeSidebarNode("a", { href: "#sub-1-2-1" }, [], { textContent: "Sub 1.2.1" });
  sub121Li.appendChild(sub121Link);
  sec12Ul.appendChild(sub121Li);
  sec12Li.appendChild(sec12Link);
  sec12Li.appendChild(sec12Ul);

  ch1Ul.appendChild(sec11Li);
  ch1Ul.appendChild(sec12Li);
  ch1Li.appendChild(ch1Link);
  ch1Li.appendChild(ch1Ul);

  const ch2Li = makeSidebarNode("li", {}, ["toctree-l2"]);
  const ch2Link = makeSidebarNode("a", { href: "ch2.html" }, [], { textContent: "Chapter 2" });
  const ch2Ul = makeSidebarNode("ul");
  const sec21Li = makeSidebarNode("li", {}, ["toctree-l3"]);
  sec21Li.appendChild(makeSidebarNode("a", { href: "ch2.html#sec-2-1" }, [], { textContent: "Sec 2.1" }));
  ch2Ul.appendChild(sec21Li);
  ch2Li.appendChild(ch2Link);
  ch2Li.appendChild(ch2Ul);

  partAUl.appendChild(ch1Li);
  partAUl.appendChild(ch2Li);
  partALi.appendChild(partALink);
  partALi.appendChild(partAUl);

  const partBLi = makeSidebarNode("li", {}, ["toctree-l1"]);
  const partBLink = makeSidebarNode("a", { href: "../part_b/index.html" }, [], { textContent: "Part B" });
  const partBUl = makeSidebarNode("ul");
  const ch3Li = makeSidebarNode("li", {}, ["toctree-l2"]);
  ch3Li.appendChild(makeSidebarNode("a", { href: "../part_b/ch3.html" }, [], { textContent: "Chapter 3" }));
  partBUl.appendChild(ch3Li);
  partBLi.appendChild(partBLink);
  partBLi.appendChild(partBUl);

  rootUl.appendChild(partALi);
  rootUl.appendChild(partBLi);
  navEl.appendChild(rootUl);
  sidebarInner.appendChild(navEl);
  doc.appendChild(sidebarInner);

  return {
    doc,
    fakeWindow,
    headingY,
    sidebarInner,
    navEl,
    partALi,
    ch1Li,
    ch1Link,
    sec11Li,
    sec11Link,
    sub111Link,
    sec12Li,
    ch2Li,
    partBLi,
  };
}

test("attachSidebarNav syncs current mode, scroll viewport, hashchange, and manual toggles", () => {
  const ctx = buildSampleSidebarTree("current", { ch1: 460, sec11: 500 });
  const ctrl = DoxtrNav.attachSidebarNav(ctx.navEl, { document: ctx.doc, window: ctx.fakeWindow });
  assert.ok(ctrl);
  assert.equal(ctrl.getMode(), "current");
  assert.equal(ctx.navEl.dataset.navEnhanced, "true");

  // Initial state at page top: Part A & Ch 1 expanded, Ch 2 & Part B & Sec 1.1 & Sec 1.2 compacted
  assert.equal(ctx.partALi.dataset.expanded, "true");
  assert.equal(ctx.ch1Li.dataset.expanded, "true");
  assert.equal(ctx.sec11Li.dataset.expanded, "false");
  assert.equal(ctx.sec12Li.dataset.expanded, "false");
  assert.equal(ctx.ch2Li.dataset.expanded, "false");
  assert.equal(ctx.partBLi.dataset.expanded, "false");

  // Page-current chapter highlighted and centered inside sidebar scroll container
  assert.equal(ctx.ch1Link.classList.contains("is-active"), true);
  assert.equal(ctx.ch1Link.getAttribute("aria-current"), "page");
  assert.equal(ctx.partALi.classList.contains("is-ancestor"), true);
  assert.ok(ctx.sidebarInner.scrollTop > 0);

  // Scrolling down into Sec 1.1 shifts active highlight & opens Sub 1.1.1
  ctx.headingY["sec-1-1"] = 40;
  ctx.fakeWindow.dispatch("scroll");
  assert.equal(ctx.sec11Link.classList.contains("is-active"), true);
  assert.equal(ctx.sec11Link.getAttribute("aria-current"), "location");
  assert.equal(ctx.ch1Link.classList.contains("is-current-page"), true);
  assert.equal(ctx.ch1Li.classList.contains("is-ancestor"), true);
  assert.equal(ctx.sec11Li.dataset.expanded, "true");
  assert.equal(ctx.sec12Li.dataset.expanded, "false");

  // Manual chevron toggle on Part B opens it and survives further scrolling
  const partBToggle = ctx.partBLi.querySelector(".doxtr-nav-toggle");
  assert.ok(partBToggle);
  partBToggle.dispatch("click");
  assert.equal(ctx.partBLi.dataset.expanded, "true");
  assert.equal(partBToggle.getAttribute("aria-expanded"), "true");
  assert.equal(ctx.partBLi.dataset.doxtrManualToggle, "true");

  // Scrolling further to Sec 1.2 compacts Sec 1.1, expands Sec 1.2, leaves manually opened Part B open
  ctx.headingY["sec-1-1"] = -300;
  ctx.headingY["sub-1-1-1"] = -120;
  ctx.headingY["sec-1-2"] = 60;
  ctx.fakeWindow.dispatch("scroll");
  assert.equal(ctx.sec11Li.dataset.expanded, "false");
  assert.equal(ctx.sec12Li.dataset.expanded, "true");
  assert.equal(ctx.partBLi.dataset.expanded, "true");

  // Scrolling back up to the top of Chapter 1 highlights Chapter 1 with aria-current="page" and compacts Sec 1.2
  ctx.headingY["sec-1-1"] = 280;
  ctx.headingY["sub-1-1-1"] = 520;
  ctx.headingY["sec-1-2"] = 900;
  ctx.fakeWindow.dispatch("scroll");
  assert.equal(ctx.ch1Link.classList.contains("is-active"), true);
  assert.equal(ctx.ch1Link.getAttribute("aria-current"), "page");
  assert.equal(ctx.sec12Li.dataset.expanded, "false");

  // Hash jump (e.g. footer/anchor jump to #sec-1-1) updates highlight immediately
  ctx.fakeWindow.location.hash = "#sec-1-1";
  ctx.fakeWindow.dispatch("hashchange");
  assert.equal(ctx.sec11Link.classList.contains("is-active"), true);
  assert.equal(ctx.sec11Li.dataset.expanded, "true");
});

test("attachSidebarNav honors current_subtree and all modes", () => {
  // current_subtree keeps all nested sections under Chapter 1 expanded while compacting Ch 2 & Part B
  const subCtx = buildSampleSidebarTree("current_subtree", {});
  const subCtrl = DoxtrNav.attachSidebarNav(subCtx.navEl, {
    document: subCtx.doc,
    window: subCtx.fakeWindow,
  });
  assert.equal(subCtrl.getMode(), "current_subtree");
  assert.equal(subCtx.partALi.dataset.expanded, "true");
  assert.equal(subCtx.ch1Li.dataset.expanded, "true");
  assert.equal(subCtx.sec11Li.dataset.expanded, "true");
  assert.equal(subCtx.sec12Li.dataset.expanded, "true");
  assert.equal(subCtx.ch2Li.dataset.expanded, "false");
  assert.equal(subCtx.partBLi.dataset.expanded, "false");

  // Scrolling in current_subtree keeps sibling section Sec 1.2 subtree expanded
  subCtx.headingY["sec-1-1"] = 45;
  subCtx.fakeWindow.dispatch("scroll");
  assert.equal(subCtx.sec11Link.classList.contains("is-active"), true);
  assert.equal(subCtx.sec12Li.dataset.expanded, "true");

  // all mode expands every part, chapter, and section across the whole tree
  const allCtx = buildSampleSidebarTree("all", {});
  const allCtrl = DoxtrNav.attachSidebarNav(allCtx.navEl, {
    document: allCtx.doc,
    window: allCtx.fakeWindow,
  });
  assert.equal(allCtrl.getMode(), "all");
  assert.equal(allCtx.partALi.dataset.expanded, "true");
  assert.equal(allCtx.ch1Li.dataset.expanded, "true");
  assert.equal(allCtx.sec11Li.dataset.expanded, "true");
  assert.equal(allCtx.sec12Li.dataset.expanded, "true");
  assert.equal(allCtx.ch2Li.dataset.expanded, "true");
  assert.equal(allCtx.partBLi.dataset.expanded, "true");
});
