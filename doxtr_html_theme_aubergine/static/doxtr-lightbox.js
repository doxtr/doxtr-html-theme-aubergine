((root, factory) => {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DoxtrLightbox = api;
  }
  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
      api.attachLightbox(document);
    });
  }
})(typeof window !== "undefined" ? window : globalThis, () => {
  "use strict";

  const IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp)(?:[?#].*)?$/i;
  const SVG_URL_RE = /\.svg(?:[?#].*)?$/i;
  const OPT_OUT_CLASSES = [
    "no-lightbox",
    "doxtr-no-lightbox",
    "doxtr-no-autofit",
    "doxtr-brand-logo",
    "doxtr-lightbox-img",
    "math",
    "emoji",
    "twemoji",
    "badge",
    "shield",
  ];
  const MIN_ZOOM_FACTOR = 0.25;
  const ZOOM_STEP_FACTOR = 1.25;

  function parsePixelDimension(value) {
    if (typeof value === "number") {
      return Number.isFinite(value) && value > 0 ? value : 0;
    }
    if (typeof value !== "string") return 0;
    const trimmed = value.trim();
    if (!trimmed) return 0;
    const match = trimmed.match(/^([0-9]+(?:\.[0-9]+)?)(?:px)?$/i);
    if (!match) return 0;
    const num = Number(match[1]);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }

  function extractInlineDimensions(el) {
    if (!el) return { width: 0, height: 0 };
    const style = el.style || {};
    const dataset = el.dataset || {};
    const getAttr = typeof el.getAttribute === "function" ? (k) => el.getAttribute(k) : () => null;

    const width =
      parsePixelDimension(style.width) ||
      parsePixelDimension(getAttr("width")) ||
      parsePixelDimension(dataset.doxtrNaturalWidth);
    const height =
      parsePixelDimension(style.height) ||
      parsePixelDimension(getAttr("height")) ||
      parsePixelDimension(dataset.doxtrNaturalHeight);
    return { width, height };
  }

  function isImageUrl(href) {
    if (!href || typeof href !== "string") return false;
    const trimmed = href.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith("data:image/")) return true;
    return IMAGE_EXT_RE.test(trimmed);
  }

  function isSvgObject(el) {
    if (!el || String(el.tagName || "").toUpperCase() !== "OBJECT") return false;
    const type = String((el.getAttribute && el.getAttribute("type")) || "").toLowerCase();
    const data = String((el.getAttribute && el.getAttribute("data")) || "");
    return type === "image/svg+xml" || SVG_URL_RE.test(data);
  }

  function hasOptOut(el) {
    if (!el) return false;
    if (el.classList) {
      for (const cls of OPT_OUT_CLASSES) {
        if (el.classList.contains(cls)) return true;
      }
    }
    if (typeof el.hasAttribute === "function" && el.hasAttribute("data-no-lightbox")) {
      return true;
    }
    if (typeof el.closest === "function" && el.closest("[data-no-lightbox], .no-lightbox, .doxtr-no-lightbox")) {
      return true;
    }
    return false;
  }

  function resolveMediaUrl(el) {
    if (!el) return "";
    const tag = String(el.tagName || "").toUpperCase();
    if (tag === "OBJECT") {
      return String((el.getAttribute && el.getAttribute("data")) || "");
    }
    return String(el.currentSrc || (el.getAttribute && el.getAttribute("src")) || "");
  }

  function getKnownPixelBox(el) {
    const natW = Number(el.naturalWidth || 0);
    const natH = Number(el.naturalHeight || 0);
    if (natW > 0 && natH > 0) return { width: natW, height: natH };
    const inlineDims = extractInlineDimensions(el);
    if (inlineDims.width > 0 && inlineDims.height > 0) return inlineDims;
    if (typeof el.getBoundingClientRect === "function") {
      const rect = el.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        return { width: rect.width, height: rect.height };
      }
    }
    return { width: 0, height: 0 };
  }

  function isZoomableMedia(el) {
    if (!el) return false;
    const tag = String(el.tagName || "").toUpperCase();
    const isImg = tag === "IMG";
    const isObj = !isImg && isSvgObject(el);
    if (!isImg && !isObj) return false;
    if (hasOptOut(el)) return false;

    const url = resolveMediaUrl(el);
    if (!url) return false;

    if (isImg && typeof el.closest === "function") {
      const link = el.closest("a");
      if (link) {
        const href = String((link.getAttribute && link.getAttribute("href")) || "");
        const isImgRefClass =
          Boolean(link.classList && link.classList.contains("image-reference"));
        const lightSrc = el.getAttribute ? el.getAttribute("data-doxtr-light-src") : "";
        const darkSrc = el.getAttribute ? el.getAttribute("data-doxtr-dark-src") : "";
        const matchesMediaHref =
          Boolean(href) && (href === url || (lightSrc && href === lightSrc) || (darkSrc && href === darkSrc));
        if (!isImgRefClass && !matchesMediaHref && !isImageUrl(href)) {
          return false;
        }
      }
    }

    const explicitOptIn =
      typeof el.getAttribute === "function" && el.getAttribute("data-doxtr-lightbox") === "true";
    if (!explicitOptIn && isImg) {
      const box = getKnownPixelBox(el);
      if (box.width > 0 && box.height > 0 && box.width <= 48 && box.height <= 48) {
        return false;
      }
    }

    return true;
  }

  function computeFitDimensions(naturalW, naturalH, stageW, stageH, options = {}) {
    if (
      !Number.isFinite(naturalW) ||
      !Number.isFinite(naturalH) ||
      !Number.isFinite(stageW) ||
      !Number.isFinite(stageH) ||
      naturalW <= 0 ||
      naturalH <= 0 ||
      stageW <= 0 ||
      stageH <= 0
    ) {
      return null;
    }

    const isVector = Boolean(options.isVector);
    const scaleToFit = Math.min(stageW / naturalW, stageH / naturalH);
    const baseScale = Math.min(isVector ? 2 : 1, scaleToFit);
    const fitWidth = Math.max(1, Math.round(naturalW * baseScale * 100) / 100);
    const fitHeight = Math.max(1, Math.round(naturalH * baseScale * 100) / 100);
    const nativeVsFit = Math.max(naturalW / fitWidth, naturalH / fitHeight);
    const maxZoomFactor = Math.min(16, Math.max(4, Math.ceil(nativeVsFit * 2)));

    return {
      fitWidth,
      fitHeight,
      baseScale,
      minZoomFactor: MIN_ZOOM_FACTOR,
      maxZoomFactor,
    };
  }

  function stepZoom(
    currentZoom,
    direction,
    minZoom = MIN_ZOOM_FACTOR,
    maxZoom = 8,
    stepFactor = ZOOM_STEP_FACTOR
  ) {
    if (direction === 0) return 1;
    const cur = Number.isFinite(currentZoom) && currentZoom > 0 ? currentZoom : 1;
    const raw = direction > 0 ? cur * stepFactor : cur / stepFactor;
    const clamped = Math.min(maxZoom, Math.max(minZoom, raw));
    if (Math.abs(clamped - 1) <= 0.02) return 1;
    return Math.round(clamped * 10000) / 10000;
  }

  function formatZoomLabel(zoomFactor) {
    if (!Number.isFinite(zoomFactor) || Math.abs(zoomFactor - 1) < 0.005) {
      return "Fit";
    }
    return `${Math.round(zoomFactor * 100)}%`;
  }

  function normalizeWhitespace(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function resolveMediaInfo(el) {
    const src = resolveMediaUrl(el);
    const isVector =
      String(el.tagName || "").toUpperCase() === "OBJECT" ||
      SVG_URL_RE.test(src) ||
      src.startsWith("data:image/svg+xml");

    let caption = "";
    if (typeof el.closest === "function") {
      const fig = el.closest("figure, .figure");
      if (fig && typeof fig.querySelector === "function") {
        const cap = fig.querySelector("figcaption, .caption, p.caption");
        if (cap) {
          caption = normalizeWhitespace(cap.textContent);
        }
      }
    }
    if (!caption && typeof el.getAttribute === "function") {
      caption = normalizeWhitespace(el.getAttribute("alt") || el.getAttribute("title") || "");
    }
    if (!caption) {
      caption = "Image preview";
    }

    const box = getKnownPixelBox(el);
    return {
      src,
      isVector,
      caption,
      naturalWidth: box.width,
      naturalHeight: box.height,
    };
  }

  function readSvgDocumentDimensions(svgRoot) {
    if (!svgRoot) return { width: 0, height: 0 };
    const getAttr =
      typeof svgRoot.getAttribute === "function" ? (k) => svgRoot.getAttribute(k) : () => null;
    const viewBox = svgRoot.viewBox && svgRoot.viewBox.baseVal;
    const vbW = viewBox && Number(viewBox.width) > 0 ? Number(viewBox.width) : 0;
    const vbH = viewBox && Number(viewBox.height) > 0 ? Number(viewBox.height) : 0;
    const attrW = parsePixelDimension(getAttr("width")) || vbW;
    const attrH = parsePixelDimension(getAttr("height")) || vbH;
    return { width: attrW, height: attrH };
  }

  function applyObjectNaturalRatio(obj, width, height) {
    if (!obj || width <= 0 || height <= 0) return;
    if (obj.dataset) {
      obj.dataset.doxtrNaturalWidth = String(width);
      obj.dataset.doxtrNaturalHeight = String(height);
    }
    if (obj.style) {
      obj.style.aspectRatio = `${width} / ${height}`;
      if (!parsePixelDimension(obj.style.width)) {
        obj.style.width = `${width}px`;
      }
      obj.style.height = "auto";
    }
  }

  function normalizeObjectSizing(obj) {
    if (!obj) return;
    const dims = extractInlineDimensions(obj);
    if (dims.width > 0 && dims.height > 0) {
      applyObjectNaturalRatio(obj, dims.width, dims.height);
    }
  }

  function addLightDismissFallback(dialog, rootWin) {
    const HtmlDialog = rootWin && rootWin.HTMLDialogElement;
    if (HtmlDialog && HtmlDialog.prototype && "closedBy" in HtmlDialog.prototype) return;
    let pointerStartedOutside = false;
    dialog.addEventListener("pointerdown", (event) => {
      if (event.target === dialog) {
        pointerStartedOutside = true;
      } else if (typeof dialog.getBoundingClientRect === "function") {
        const rect = dialog.getBoundingClientRect();
        pointerStartedOutside =
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom;
      } else {
        pointerStartedOutside = false;
      }
    });
    dialog.addEventListener("pointerup", () => {
      if (pointerStartedOutside && dialog.open && typeof dialog.close === "function") {
        dialog.close();
      }
      pointerStartedOutside = false;
    });
  }

  function isPrimaryEditable(target) {
    if (!target) return false;
    const tag = String(target.tagName || "").toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(target.isContentEditable);
  }

  function attachLightbox(rootDocument, options = {}) {
    if (!rootDocument) return null;
    const rootWin =
      options.window || (typeof window !== "undefined" ? window : { addEventListener() {}, removeEventListener() {} });

    const dialog =
      typeof rootDocument.getElementById === "function"
        ? rootDocument.getElementById("doxtr-lightbox")
        : null;
    if (!dialog) return null;

    const q = (sel) => (typeof dialog.querySelector === "function" ? dialog.querySelector(sel) : null);
    const captionEl = q("[data-doxtr-lightbox-caption]");
    const zoomOutBtn = q("[data-doxtr-lightbox-zoom-out]");
    const zoomResetBtn = q("[data-doxtr-lightbox-zoom-reset]");
    const zoomLabelEl = q("[data-doxtr-lightbox-zoom-label]");
    const zoomInBtn = q("[data-doxtr-lightbox-zoom-in]");
    const closeBtn = q("[data-doxtr-lightbox-close]");
    const stageEl = q("[data-doxtr-lightbox-stage]");
    const imgEl = q("[data-doxtr-lightbox-img]");

    if (!stageEl || !imgEl) return null;

    addLightDismissFallback(dialog, rootWin);

    let activeSourceEl = null;
    let activeInfo = null;
    let openerEl = null;
    let zoomFactor = 1;
    let fitState = null;

    function measureStageInnerBox() {
      if (typeof options.measureStage === "function") {
        return options.measureStage(stageEl);
      }
      const rect = typeof stageEl.getBoundingClientRect === "function" ? stageEl.getBoundingClientRect() : null;
      const clientW = Number(stageEl.clientWidth || (rect && rect.width) || 0);
      const clientH = Number(stageEl.clientHeight || (rect && rect.height) || 0);
      let padX = 32;
      let padY = 32;
      if (typeof rootWin.getComputedStyle === "function") {
        try {
          const cs = rootWin.getComputedStyle(stageEl);
          padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
          padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
        } catch (_) {}
      }
      return {
        width: Math.max(120, clientW - padX),
        height: Math.max(120, clientH - padY),
      };
    }

    function updateToolbarState() {
      const minZoom = fitState ? fitState.minZoomFactor : MIN_ZOOM_FACTOR;
      const maxZoom = fitState ? fitState.maxZoomFactor : 8;
      if (zoomLabelEl) {
        zoomLabelEl.textContent = formatZoomLabel(zoomFactor);
      }
      if (zoomResetBtn) {
        zoomResetBtn.setAttribute("aria-pressed", String(Math.abs(zoomFactor - 1) < 0.005));
      }
      if (zoomOutBtn) {
        zoomOutBtn.disabled = zoomFactor <= minZoom + 0.001;
      }
      if (zoomInBtn) {
        zoomInBtn.disabled = zoomFactor >= maxZoom - 0.001;
      }
    }

    function renderAtCurrentZoom(preserveCenter = true) {
      if (!activeInfo) return;

      const stageBox = measureStageInnerBox();
      const natW = Number(imgEl.naturalWidth || 0) || activeInfo.naturalWidth;
      const natH = Number(imgEl.naturalHeight || 0) || activeInfo.naturalHeight;
      fitState = computeFitDimensions(natW, natH, stageBox.width, stageBox.height, {
        isVector: activeInfo.isVector,
      });

      if (!fitState) {
        if (imgEl.dataset) imgEl.dataset.fitFallback = "true";
        if (imgEl.style) {
          imgEl.style.width = "";
          imgEl.style.height = "";
        }
        if (stageEl.dataset) delete stageEl.dataset.pannable;
        updateToolbarState();
        return;
      }

      if (imgEl.dataset) delete imgEl.dataset.fitFallback;

      const prevW = parsePixelDimension(imgEl.style && imgEl.style.width) || fitState.fitWidth;
      const prevH = parsePixelDimension(imgEl.style && imgEl.style.height) || fitState.fitHeight;
      const stageClientW = Number(stageEl.clientWidth || stageBox.width);
      const stageClientH = Number(stageEl.clientHeight || stageBox.height);
      const relX =
        preserveCenter && prevW > 0
          ? (Number(stageEl.scrollLeft || 0) + stageClientW / 2) / prevW
          : 0.5;
      const relY =
        preserveCenter && prevH > 0
          ? (Number(stageEl.scrollTop || 0) + stageClientH / 2) / prevH
          : 0.5;

      zoomFactor = Math.min(fitState.maxZoomFactor, Math.max(fitState.minZoomFactor, zoomFactor));
      const targetW = Math.max(1, Math.round(fitState.fitWidth * zoomFactor));
      const targetH = Math.max(1, Math.round(fitState.fitHeight * zoomFactor));

      if (imgEl.style) {
        imgEl.style.width = `${targetW}px`;
        imgEl.style.height = `${targetH}px`;
      }

      const overflows = targetW > stageBox.width + 2 || targetH > stageBox.height + 2;
      if (stageEl.dataset) {
        if (overflows) stageEl.dataset.pannable = "true";
        else delete stageEl.dataset.pannable;
      }

      if (preserveCenter && overflows) {
        stageEl.scrollLeft = Math.max(0, relX * targetW - stageClientW / 2);
        stageEl.scrollTop = Math.max(0, relY * targetH - stageClientH / 2);
      } else if (!overflows) {
        stageEl.scrollLeft = 0;
        stageEl.scrollTop = 0;
      }

      updateToolbarState();
    }

    function applyZoomDirection(direction) {
      if (!dialog.open || !activeInfo) return;
      const minZoom = fitState ? fitState.minZoomFactor : MIN_ZOOM_FACTOR;
      const maxZoom = fitState ? fitState.maxZoomFactor : 8;
      zoomFactor = stepZoom(zoomFactor, direction, minZoom, maxZoom, ZOOM_STEP_FACTOR);
      renderAtCurrentZoom(direction !== 0);
    }

    function openForElement(sourceEl) {
      if (!sourceEl) return;
      const info = resolveMediaInfo(sourceEl);
      if (!info.src) return;

      openerEl = rootDocument.activeElement || sourceEl;
      activeSourceEl = sourceEl;
      activeInfo = info;
      zoomFactor = 1;
      fitState = null;

      if (captionEl) captionEl.textContent = info.caption;
      imgEl.setAttribute("src", info.src);
      imgEl.setAttribute("alt", info.caption);
      if (imgEl.dataset) imgEl.dataset.fitFallback = "true";
      if (imgEl.style) {
        imgEl.style.width = "";
        imgEl.style.height = "";
      }

      if (!dialog.open && typeof dialog.showModal === "function") {
        dialog.showModal();
      }

      const raf = typeof rootWin.requestAnimationFrame === "function" ? rootWin.requestAnimationFrame : (fn) => fn();
      raf(() => {
        renderAtCurrentZoom(false);
        const focusTarget = zoomInBtn || closeBtn;
        if (focusTarget && typeof focusTarget.focus === "function") {
          focusTarget.focus();
        }
      });
    }

    function closeDialog() {
      if (dialog.open && typeof dialog.close === "function") {
        dialog.close();
      }
    }

    imgEl.addEventListener("load", () => {
      if (dialog.open) {
        renderAtCurrentZoom(zoomFactor !== 1);
      }
    });

    imgEl.addEventListener("dblclick", () => {
      if (!dialog.open) return;
      zoomFactor = Math.abs(zoomFactor - 1) < 0.01 ? 2 : 1;
      renderAtCurrentZoom(zoomFactor !== 1);
    });

    if (zoomOutBtn) zoomOutBtn.addEventListener("click", () => applyZoomDirection(-1));
    if (zoomInBtn) zoomInBtn.addEventListener("click", () => applyZoomDirection(1));
    if (zoomResetBtn) zoomResetBtn.addEventListener("click", () => applyZoomDirection(0));
    if (closeBtn) closeBtn.addEventListener("click", closeDialog);

    dialog.addEventListener("close", () => {
      const toRestore = openerEl;
      activeSourceEl = null;
      activeInfo = null;
      fitState = null;
      zoomFactor = 1;
      openerEl = null;
      if (imgEl.style) {
        imgEl.style.width = "";
        imgEl.style.height = "";
      }
      if (stageEl.dataset) {
        delete stageEl.dataset.pannable;
        delete stageEl.dataset.panning;
      }
      if (toRestore && toRestore.isConnected !== false && typeof toRestore.focus === "function") {
        toRestore.focus();
      }
    });

    // Drag-to-pan when zoomed larger than stage viewport
    let panState = null;
    stageEl.addEventListener("pointerdown", (event) => {
      if (!dialog.open || !(stageEl.dataset && stageEl.dataset.pannable === "true")) return;
      if (event.button !== undefined && event.button !== 0) return;
      panState = {
        x: event.clientX || 0,
        y: event.clientY || 0,
        scrollLeft: Number(stageEl.scrollLeft || 0),
        scrollTop: Number(stageEl.scrollTop || 0),
      };
      if (stageEl.dataset) stageEl.dataset.panning = "true";
    });
    stageEl.addEventListener("pointermove", (event) => {
      if (!panState) return;
      const dx = (event.clientX || 0) - panState.x;
      const dy = (event.clientY || 0) - panState.y;
      stageEl.scrollLeft = panState.scrollLeft - dx;
      stageEl.scrollTop = panState.scrollTop - dy;
    });
    const endPan = () => {
      panState = null;
      if (stageEl.dataset) delete stageEl.dataset.panning;
    };
    stageEl.addEventListener("pointerup", endPan);
    stageEl.addEventListener("pointercancel", endPan);

    // Ctrl/Meta + scroll wheel zoom while inside the viewer stage
    stageEl.addEventListener(
      "wheel",
      (event) => {
        if (!dialog.open || !(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        applyZoomDirection(event.deltaY < 0 ? 1 : -1);
      },
      { passive: false }
    );

    const onKeydown = (event) => {
      if (!dialog.open || isPrimaryEditable(event.target)) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        if (typeof event.stopPropagation === "function") event.stopPropagation();
        applyZoomDirection(1);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        if (typeof event.stopPropagation === "function") event.stopPropagation();
        applyZoomDirection(-1);
      } else if (event.key === "0") {
        event.preventDefault();
        if (typeof event.stopPropagation === "function") event.stopPropagation();
        applyZoomDirection(0);
      }
    };
    rootDocument.addEventListener("keydown", onKeydown);

    const onResize = () => {
      if (dialog.open) renderAtCurrentZoom(false);
    };
    const onThemeChange = () => {
      if (!dialog.open || !activeSourceEl) return;
      const nextUrl = resolveMediaUrl(activeSourceEl);
      if (nextUrl && imgEl.getAttribute("src") !== nextUrl) {
        activeInfo = resolveMediaInfo(activeSourceEl);
        imgEl.setAttribute("src", nextUrl);
      }
    };
    if (typeof rootWin.addEventListener === "function") {
      rootWin.addEventListener("resize", onResize);
      rootWin.addEventListener("doxtr:themechange", onThemeChange);
    }

    function wireImageElement(img) {
      if (img.dataset && img.dataset.doxtrLightboxWired === "true") return;
      if (img.dataset) img.dataset.doxtrLightboxWired = "true";
      img.setAttribute("data-doxtr-zoomable", "true");

      const link = typeof img.closest === "function" ? img.closest("a") : null;
      const info = resolveMediaInfo(img);
      const label = `Enlarge image: ${info.caption}`;

      if (link) {
        link.setAttribute("data-doxtr-zoomable", "true");
        if (!link.getAttribute("aria-label")) {
          link.setAttribute("aria-label", label);
        }
        link.addEventListener("click", (event) => {
          event.preventDefault();
          openForElement(img);
        });
        return;
      }

      if (!img.getAttribute("tabindex")) {
        img.setAttribute("tabindex", "0");
      }
      if (!img.getAttribute("role")) {
        img.setAttribute("role", "button");
      }
      if (!img.getAttribute("aria-label")) {
        img.setAttribute("aria-label", label);
      }
      img.addEventListener("click", (event) => {
        event.preventDefault();
        openForElement(img);
      });
      img.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openForElement(img);
        }
      });
    }

    function attachSvgDocClickHandler(obj, btn) {
      let bound = false;
      try {
        const svgDoc = obj.contentDocument;
        const svgRoot = svgDoc && svgDoc.documentElement;
        if (svgRoot) {
          const svgDims = readSvgDocumentDimensions(svgRoot);
          if (svgDims.width > 0 && svgDims.height > 0) {
            applyObjectNaturalRatio(obj, svgDims.width, svgDims.height);
          }
          if (!svgRoot.dataset || svgRoot.dataset.doxtrLightboxBound !== "true") {
            if (svgRoot.dataset) svgRoot.dataset.doxtrLightboxBound = "true";
            if (svgRoot.style && !svgRoot.style.cursor) {
              svgRoot.style.cursor = "zoom-in";
            }
            svgDoc.addEventListener("click", (event) => {
              const t = event.target;
              if (t && typeof t.closest === "function" && t.closest("a, area")) return;
              event.preventDefault();
              openForElement(obj);
            });
          }
          bound = true;
        }
      } catch (_) {}
      if (!bound && btn && btn.dataset) {
        btn.dataset.alwaysVisible = "true";
      }
    }

    function wireObjectElement(obj) {
      if (obj.dataset && obj.dataset.doxtrLightboxWired === "true") return;
      if (obj.dataset) obj.dataset.doxtrLightboxWired = "true";
      obj.setAttribute("data-doxtr-zoomable", "true");
      normalizeObjectSizing(obj);

      let wrap = typeof obj.closest === "function" ? obj.closest(".doxtr-media-zoom-wrap") : null;
      if (!wrap && obj.parentNode && typeof rootDocument.createElement === "function") {
        wrap = rootDocument.createElement("div");
        wrap.className = "doxtr-media-zoom-wrap";
        if (obj.classList && obj.classList.contains("align-center")) {
          wrap.classList.add("is-centered");
        }
        obj.parentNode.insertBefore(wrap, obj);
        wrap.appendChild(obj);
      }

      let btn = wrap && typeof wrap.querySelector === "function" ? wrap.querySelector(".doxtr-media-zoom-btn") : null;
      if (wrap && !btn && typeof rootDocument.createElement === "function") {
        btn = rootDocument.createElement("button");
        btn.type = "button";
        btn.className = "doxtr-media-zoom-btn";
        btn.textContent = "Zoom";
        const info = resolveMediaInfo(obj);
        btn.setAttribute("aria-label", `Enlarge diagram: ${info.caption}`);
        btn.setAttribute("title", "Open zoomable view");
        btn.addEventListener("click", (event) => {
          event.preventDefault();
          openForElement(obj);
        });
        wrap.appendChild(btn);
      }

      attachSvgDocClickHandler(obj, btn);
      if (typeof obj.addEventListener === "function") {
        obj.addEventListener("load", () => attachSvgDocClickHandler(obj, btn));
      }
    }

    function scanArticleMedia() {
      const mediaNodes =
        typeof rootDocument.querySelectorAll === "function"
          ? rootDocument.querySelectorAll(".doxtr-article img, .doxtr-article object")
          : [];
      for (const el of mediaNodes) {
        if (isSvgObject(el)) {
          if (!hasOptOut(el) && resolveMediaUrl(el)) {
            wireObjectElement(el);
          }
          continue;
        }
        if (String(el.tagName || "").toUpperCase() === "IMG") {
          if (el.closest && el.closest("object")) continue;
          if (isZoomableMedia(el)) {
            wireImageElement(el);
          }
        }
      }
    }

    scanArticleMedia();

    return {
      open: openForElement,
      close: closeDialog,
      zoomIn: () => applyZoomDirection(1),
      zoomOut: () => applyZoomDirection(-1),
      resetZoom: () => applyZoomDirection(0),
      scan: scanArticleMedia,
      getZoomFactor: () => zoomFactor,
    };
  }

  return {
    parsePixelDimension,
    extractInlineDimensions,
    isImageUrl,
    isSvgObject,
    isZoomableMedia,
    computeFitDimensions,
    stepZoom,
    formatZoomLabel,
    resolveMediaInfo,
    normalizeObjectSizing,
    attachLightbox,
  };
});
