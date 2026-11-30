import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const DoxtrLightbox = require("../doxtr_html_theme_aubergine/static/doxtr-lightbox.js");

test("parsePixelDimension extracts positive pixel sizes and rejects percentages/keywords", () => {
  assert.equal(DoxtrLightbox.parsePixelDimension("2400px"), 2400);
  assert.equal(DoxtrLightbox.parsePixelDimension("500.5px"), 500.5);
  assert.equal(DoxtrLightbox.parsePixelDimension("800"), 800);
  assert.equal(DoxtrLightbox.parsePixelDimension(640), 640);
  assert.equal(DoxtrLightbox.parsePixelDimension("100%"), 0);
  assert.equal(DoxtrLightbox.parsePixelDimension("auto"), 0);
  assert.equal(DoxtrLightbox.parsePixelDimension(""), 0);
  assert.equal(DoxtrLightbox.parsePixelDimension(null), 0);
});

test("computeFitDimensions scales wide and tall images down to viewport while preserving aspect ratio", () => {
  // Very wide roadmap (4000x500) in 1200x700 stage
  const wide = DoxtrLightbox.computeFitDimensions(4000, 500, 1200, 700, { isVector: false });
  assert.equal(wide.fitWidth, 1200);
  assert.equal(wide.fitHeight, 150);
  assert.ok(wide.maxZoomFactor >= 7);

  // Very tall portrait diagram (600x2400) in 1200x700 stage
  const tall = DoxtrLightbox.computeFitDimensions(600, 2400, 1200, 700, { isVector: false });
  assert.equal(tall.fitHeight, 700);
  assert.equal(tall.fitWidth, 175);

  // Small raster image (300x200) does not upscale blurrily beyond native pixels
  const smallRaster = DoxtrLightbox.computeFitDimensions(300, 200, 1200, 700, { isVector: false });
  assert.equal(smallRaster.fitWidth, 300);
  assert.equal(smallRaster.fitHeight, 200);

  // Vector SVG (300x150) scales cleanly up to 2x while wide SVG (3000x400) scales down to fit
  const smallVec = DoxtrLightbox.computeFitDimensions(300, 150, 1200, 700, { isVector: true });
  assert.equal(smallVec.fitWidth, 600);
  assert.equal(smallVec.fitHeight, 300);
  const wideVec = DoxtrLightbox.computeFitDimensions(3000, 400, 1200, 700, { isVector: true });
  assert.equal(wideVec.fitWidth, 1200);
  assert.equal(wideVec.fitHeight, 160);
});

test("stepZoom and formatZoomLabel handle zooming in, out, clamping, and snap-to-fit reset", () => {
  assert.equal(DoxtrLightbox.formatZoomLabel(1), "Fit");
  assert.equal(DoxtrLightbox.formatZoomLabel(1.25), "125%");

  const z1 = DoxtrLightbox.stepZoom(1, 1, 0.25, 8, 1.25);
  assert.equal(z1, 1.25);
  assert.equal(DoxtrLightbox.formatZoomLabel(z1), "125%");

  const zBack = DoxtrLightbox.stepZoom(z1, -1, 0.25, 8, 1.25);
  assert.equal(zBack, 1);
  assert.equal(DoxtrLightbox.formatZoomLabel(zBack), "Fit");

  assert.equal(DoxtrLightbox.stepZoom(0.25, -1, 0.25, 8, 1.25), 0.25);
  assert.equal(DoxtrLightbox.stepZoom(8, 1, 0.25, 8, 1.25), 8);
  assert.equal(DoxtrLightbox.stepZoom(2.5, 0, 0.25, 8, 1.25), 1);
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
      } else if (force) set.add(c);
      else set.delete(c);
    },
    contains: (c) => set.has(c),
  };
}

function makeFakeElement(tagName, attrs = {}, classes = [], extra = {}) {
  const listeners = {};
  const dataset = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("data-")) {
      const camel = k
        .slice(5)
        .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      dataset[camel] = String(v);
    }
  }
  const el = {
    tagName: String(tagName).toUpperCase(),
    attrs: { ...attrs },
    dataset,
    children: [],
    parentNode: null,
    style: { ...(extra.style || {}) },
    classList: makeClassList(classes),
    textContent: extra.textContent || "",
    clientWidth: extra.clientWidth || 0,
    clientHeight: extra.clientHeight || 0,
    scrollLeft: 0,
    scrollTop: 0,
    naturalWidth: extra.naturalWidth || 0,
    naturalHeight: extra.naturalHeight || 0,
    open: Boolean(extra.open),
    isConnected: true,
    disabled: false,
    set className(val) {
      el.classList = makeClassList(String(val || "").split(/\s+/).filter(Boolean));
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    hasAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k);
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
      const tokens = selector.split(",").map((s) => s.trim());
      let cur = this;
      while (cur) {
        for (const tok of tokens) {
          if (tok === "a" && cur.tagName === "A") return cur;
          if ((tok === "figure" || tok === ".figure") && (cur.tagName === "FIGURE" || cur.classList.contains("figure"))) {
            return cur;
          }
          if (tok === "object" && cur.tagName === "OBJECT") return cur;
          if (tok.startsWith(".") && cur.classList.contains(tok.slice(1))) return cur;
          if (tok.startsWith("[") && tok.endsWith("]") && cur.hasAttribute(tok.slice(1, -1))) return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
    querySelectorAll(selector) {
      const parts = selector.split(",").map((s) => s.trim());
      const out = [];
      const matchesOne = (node, sel) => {
        if (sel.includes(" ")) {
          const [anc, desc] = sel.split(/\s+/, 2);
          return matchesOne(node, desc) && Boolean(node.parentNode && node.parentNode.closest(anc));
        }
        if (sel.startsWith("[") && sel.endsWith("]")) return node.hasAttribute(sel.slice(1, -1));
        if (sel.startsWith(".")) return node.classList.contains(sel.slice(1));
        return node.tagName === sel.toUpperCase();
      };
      const walk = (node) => {
        for (const child of node.children) {
          if (parts.some((p) => matchesOne(child, p))) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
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
      return extra.rect || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    },
  };
  return el;
}

test("isZoomableMedia distinguishes diagrams and image references from logos, icons, and web links", () => {
  const articleImg = makeFakeElement("img", { src: "_images/roadmap.png" }, [], {
    naturalWidth: 2400,
    naturalHeight: 500,
  });
  assert.equal(DoxtrLightbox.isZoomableMedia(articleImg), true);

  const imgRefLink = makeFakeElement("a", { href: "_images/roadmap.png" }, ["image-reference"]);
  const nestedImg = makeFakeElement("img", { src: "_images/roadmap.png" }, [], {
    naturalWidth: 1600,
    naturalHeight: 400,
  });
  imgRefLink.appendChild(nestedImg);
  assert.equal(DoxtrLightbox.isZoomableMedia(nestedImg), true);

  // PlantUML PNG link without image-reference class is still zoomable because href points to image
  const plantumlLink = makeFakeElement("a", { href: "_images/plantuml-123.png" });
  const plantumlImg = makeFakeElement("img", { src: "_images/plantuml-123.png" }, [], {
    naturalWidth: 2200,
    naturalHeight: 450,
  });
  plantumlLink.appendChild(plantumlImg);
  assert.equal(DoxtrLightbox.isZoomableMedia(plantumlImg), true);

  // Linked badge or external web link image must navigate normally instead of opening lightbox
  const extLink = makeFakeElement("a", { href: "https://example.com/docs" });
  const linkedImg = makeFakeElement("img", { src: "_images/banner.png" }, [], {
    naturalWidth: 800,
    naturalHeight: 200,
  });
  extLink.appendChild(linkedImg);
  assert.equal(DoxtrLightbox.isZoomableMedia(linkedImg), false);

  const brandLogo = makeFakeElement("img", { src: "_static/logo.png" }, ["doxtr-brand-logo"], {
    naturalWidth: 200,
    naturalHeight: 40,
  });
  assert.equal(DoxtrLightbox.isZoomableMedia(brandLogo), false);

  const optedOut = makeFakeElement("img", { src: "_images/pic.png" }, ["no-lightbox"], {
    naturalWidth: 1200,
    naturalHeight: 600,
  });
  assert.equal(DoxtrLightbox.isZoomableMedia(optedOut), false);

  const smallIcon = makeFakeElement("img", { src: "_static/icon.png" }, [], {
    naturalWidth: 24,
    naturalHeight: 24,
  });
  assert.equal(DoxtrLightbox.isZoomableMedia(smallIcon), false);

  const svgObj = makeFakeElement("object", { type: "image/svg+xml", data: "_images/roadmap.svg" });
  assert.equal(DoxtrLightbox.isZoomableMedia(svgObj), true);
});

test("attachLightbox opens wide image scaled to screen, zooms in/out, wraps SVG object, and reacts to themechange", () => {
  const focusState = { current: null };
  const winListeners = {};
  const fakeWindow = {
    HTMLDialogElement: { prototype: { closedBy: "any" } },
    addEventListener: (type, fn) => {
      (winListeners[type] = winListeners[type] || []).push(fn);
    },
    removeEventListener() {},
    requestAnimationFrame: (fn) => fn(),
  };

  const doc = makeFakeElement("document");
  doc.activeElement = null;
  doc.getElementById = (id) => doc.querySelectorAll("*").find((n) => n.attrs && n.attrs.id === id) || null;
  doc.createElement = (tag) => makeFakeElement(tag);
  const origQSA = doc.querySelectorAll.bind(doc);
  doc.querySelectorAll = (sel) => {
    if (sel === "*") {
      const all = [];
      const walk = (n) => {
        for (const c of n.children) {
          all.push(c);
          walk(c);
        }
      };
      walk(doc);
      return all;
    }
    return origQSA(sel);
  };

  const article = makeFakeElement("article", {}, ["doxtr-article"]);
  const figure = makeFakeElement("figure");
  const wideImg = makeFakeElement(
    "img",
    {
      src: "_images/wide-roadmap-light.png",
      "data-doxtr-light-src": "_images/wide-roadmap-light.png",
      "data-doxtr-dark-src": "_images/wide-roadmap-dark.png",
      alt: "Roadmap alt",
    },
    [],
    { naturalWidth: 3200, naturalHeight: 600 }
  );
  wideImg.focus = () => {
    focusState.current = wideImg;
  };
  const figcaption = makeFakeElement("figcaption", {}, [], { textContent: "Long Running Roadmap" });
  figure.appendChild(wideImg);
  figure.appendChild(figcaption);
  article.appendChild(figure);

  const plantumlP = makeFakeElement("p", {}, ["plantuml"]);
  const svgObj = makeFakeElement(
    "object",
    {
      type: "image/svg+xml",
      data: "_images/plantuml-roadmap.svg",
    },
    [],
    { style: { width: "2400px", height: "500px" } }
  );
  plantumlP.appendChild(svgObj);
  article.appendChild(plantumlP);
  doc.appendChild(article);

  const dialog = makeFakeElement("dialog", { id: "doxtr-lightbox" }, ["doxtr-lightbox"]);
  dialog.showModal = () => {
    dialog.open = true;
  };
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatch("close");
  };
  const captionEl = makeFakeElement("p", { "data-doxtr-lightbox-caption": "" });
  const zoomOutBtn = makeFakeElement("button", { "data-doxtr-lightbox-zoom-out": "" });
  const zoomResetBtn = makeFakeElement("button", { "data-doxtr-lightbox-zoom-reset": "" });
  const zoomLabelEl = makeFakeElement("span", { "data-doxtr-lightbox-zoom-label": "" }, [], { textContent: "Fit" });
  zoomResetBtn.appendChild(zoomLabelEl);
  const zoomInBtn = makeFakeElement("button", { "data-doxtr-lightbox-zoom-in": "" });
  zoomInBtn.focus = () => {
    focusState.current = zoomInBtn;
  };
  const closeBtn = makeFakeElement("button", { "data-doxtr-lightbox-close": "" });
  const stageEl = makeFakeElement("div", { "data-doxtr-lightbox-stage": "" }, [], {
    clientWidth: 1000,
    clientHeight: 600,
  });
  const lightboxImg = makeFakeElement("img", { "data-doxtr-lightbox-img": "" });
  stageEl.appendChild(lightboxImg);
  dialog.appendChild(captionEl);
  dialog.appendChild(zoomOutBtn);
  dialog.appendChild(zoomResetBtn);
  dialog.appendChild(zoomInBtn);
  dialog.appendChild(closeBtn);
  dialog.appendChild(stageEl);
  doc.appendChild(dialog);

  const ctrl = DoxtrLightbox.attachLightbox(doc, {
    window: fakeWindow,
    measureStage: () => ({ width: 1000, height: 600 }),
  });
  assert.ok(ctrl);

  // SVG <object> aspect-ratio normalized and zoom button injected
  assert.equal(svgObj.style.aspectRatio, "2400 / 500");
  assert.equal(svgObj.style.height, "auto");
  const zoomWrapBtn = plantumlP.querySelector(".doxtr-media-zoom-btn");
  assert.ok(zoomWrapBtn);

  // Click wide article image -> opens lightbox scaled down to fit 1000x600 stage (1000x188)
  wideImg.dispatch("click");
  assert.equal(dialog.open, true);
  assert.equal(captionEl.textContent, "Long Running Roadmap");
  assert.equal(lightboxImg.getAttribute("src"), "_images/wide-roadmap-light.png");
  assert.equal(lightboxImg.style.width, "1000px");
  assert.equal(lightboxImg.style.height, "188px");
  assert.equal(zoomLabelEl.textContent, "Fit");

  // Zoom in -> enlarges beyond 1000px width & enables panning
  zoomInBtn.dispatch("click");
  assert.equal(lightboxImg.style.width, "1250px");
  assert.equal(zoomLabelEl.textContent, "125%");
  assert.equal(stageEl.dataset.pannable, "true");

  // Keyboard '+' zooms in again, '-' zooms back down, '0' resets to Fit
  doc.dispatch("keydown", { key: "+" });
  assert.equal(zoomLabelEl.textContent, "156%");
  doc.dispatch("keydown", { key: "-" });
  assert.equal(zoomLabelEl.textContent, "125%");
  doc.dispatch("keydown", { key: "0" });
  assert.equal(zoomLabelEl.textContent, "Fit");
  assert.equal(lightboxImg.style.width, "1000px");

  // Theme switch updates active lightbox image if source has dark variant
  wideImg.setAttribute("src", "_images/wide-roadmap-dark.png");
  for (const fn of winListeners["doxtr:themechange"] || []) fn({});
  assert.equal(lightboxImg.getAttribute("src"), "_images/wide-roadmap-dark.png");

  closeBtn.dispatch("click");
  assert.equal(dialog.open, false);

  // Clicking injected Zoom button on SVG <object> opens diagram scaled to fit 1000x600
  zoomWrapBtn.dispatch("click");
  assert.equal(dialog.open, true);
  assert.equal(lightboxImg.getAttribute("src"), "_images/plantuml-roadmap.svg");
  assert.equal(lightboxImg.style.width, "1000px");
  assert.equal(lightboxImg.style.height, "208px");
});
