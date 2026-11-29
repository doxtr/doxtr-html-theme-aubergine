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
