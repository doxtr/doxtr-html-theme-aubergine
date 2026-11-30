((root, factory) => {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DoxtrNav = api;
  }
  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
      document.querySelectorAll("[data-doxtr-top-nav]").forEach((navEl) => {
        api.attachTopNavOverflow(navEl);
      });
      document.querySelectorAll("[data-doxtr-sidebar-nav]").forEach((navEl) => {
        api.attachSidebarNav(navEl);
      });
    });
  }
})(typeof window !== "undefined" ? window : globalThis, () => {
  "use strict";

  const EXPAND_MODES = {
    current: "current",
    active: "current",
    compact: "current",
    collapsed: "current",
    current_subtree: "current_subtree",
    "current-subtree": "current_subtree",
    subtree: "current_subtree",
    branch: "current_subtree",
    children: "current_subtree",
    all: "all",
    full: "all",
    expanded: "all",
    always: "all",
  };

  function normalizeExpandMode(mode) {
    if (mode === true) return "all";
    if (mode === false || mode === null || mode === undefined) return "current";
    const key = String(mode).trim().toLowerCase().replace(/\s+/g, "_");
    return EXPAND_MODES[key] || "current";
  }

  function decodeFragment(raw) {
    try {
      return decodeURIComponent(raw);
    } catch (_) {
      return raw;
    }
  }

  function normalizePathname(pathname) {
    const clean = String(pathname || "/");
    return clean.startsWith("/") ? clean : `/${clean}`;
  }

  /**
   * Extract a DOM element ID if `href` targets an in-page fragment on the current page.
   * Handles bare `#sec`, `page.html#sec`, and Sphinx singlehtml `#document-foo#sec` links.
   */
  function extractInPageFragment(href, currentPathname, options = {}) {
    if (!href || typeof href !== "string") return null;
    const trimmed = href.trim();
    if (!trimmed || trimmed === "#") return null;
    const lower = trimmed.toLowerCase();
    if (lower.startsWith("javascript:") || lower.startsWith("mailto:") || lower.startsWith("tel:")) {
      return null;
    }

    if (trimmed.startsWith("#")) {
      const idx = trimmed.lastIndexOf("#");
      const frag = trimmed.slice(idx + 1);
      return frag ? decodeFragment(frag) : null;
    }

    const hashIdx = trimmed.indexOf("#");
    if (hashIdx < 0) return null;

    const curPath = normalizePathname(currentPathname);
    const curOrigin = options.origin || "https://doxtr.local";
    try {
      const baseHref = `${curOrigin.replace(/\/+$/, "")}${curPath}`;
      const resolved = new URL(trimmed, baseHref);
      if (resolved.origin !== new URL(baseHref).origin) return null;
      if (resolved.pathname !== curPath) return null;
      const hash = resolved.hash || "";
      if (hash.length <= 1) return null;
      const lastIdx = hash.lastIndexOf("#");
      const frag = hash.slice(lastIdx + 1);
      return frag ? decodeFragment(frag) : null;
    } catch (_) {
      return null;
    }
  }

  /**
   * Pick the currently active heading ID from ordered `{ id, top }` measurements.
   * Returns `null` when above the first section (top of current chapter page).
   */
  function findActiveHeadingId(headings, activationOffset = 104, atBottom = false) {
    const items = Array.isArray(headings) ? headings : [];
    if (items.length === 0) return null;

    const threshold = Number.isFinite(activationOffset) ? activationOffset : 104;
    let activeId = null;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item || !item.id || !Number.isFinite(item.top)) continue;
      if (item.top <= threshold + 0.5) {
        activeId = item.id;
      }
    }

    if (atBottom) {
      for (let i = items.length - 1; i >= 0; i -= 1) {
        if (items[i] && items[i].id) return items[i].id;
      }
    }
    return activeId;
  }

  /**
   * Compute which expandable branch node IDs should be expanded for a given mode:
   * - `"all"`: every node with children
   * - `"current"`: ancestors of active node + active node itself
   * - `"current_subtree"`: ancestors of page current node + entire subtree under it (+ active path)
   */
  function computeExpandedBranches(nodes, mode, pageCurrentId, activeId) {
    const list = Array.isArray(nodes) ? nodes : [];
    const byId = new Map();
    const childrenById = new Map();

    for (const node of list) {
      if (!node || !node.id) continue;
      byId.set(node.id, node);
      if (node.parentId) {
        let bucket = childrenById.get(node.parentId);
        if (!bucket) {
          bucket = [];
          childrenById.set(node.parentId, bucket);
        }
        bucket.push(node.id);
      }
    }

    const normalized = normalizeExpandMode(mode);
    const expanded = new Set();

    if (normalized === "all") {
      for (const node of list) {
        if (node && node.hasChildren) expanded.add(node.id);
      }
      return expanded;
    }

    function expandAncestorsAndSelf(startId) {
      let curId = startId;
      const visited = new Set();
      while (curId && byId.has(curId) && !visited.has(curId)) {
        visited.add(curId);
        const node = byId.get(curId);
        if (node.hasChildren) expanded.add(node.id);
        curId = node.parentId || null;
      }
    }

    function expandSubtree(rootId) {
      if (!rootId || !byId.has(rootId)) return;
      const queue = [rootId];
      const visited = new Set();
      while (queue.length > 0) {
        const curId = queue.shift();
        if (visited.has(curId)) continue;
        visited.add(curId);
        const node = byId.get(curId);
        if (node && node.hasChildren) expanded.add(node.id);
        const children = childrenById.get(curId);
        if (children) {
          for (const childId of children) queue.push(childId);
        }
      }
    }

    const focusId = activeId && byId.has(activeId) ? activeId : pageCurrentId;
    if (normalized === "current_subtree") {
      const rootId = pageCurrentId && byId.has(pageCurrentId) ? pageCurrentId : focusId;
      if (rootId) {
        expandAncestorsAndSelf(rootId);
        expandSubtree(rootId);
      }
      if (focusId && focusId !== rootId) {
        expandAncestorsAndSelf(focusId);
      }
      return expanded;
    }

    if (focusId) {
      expandAncestorsAndSelf(focusId);
    }
    return expanded;
  }

  /**
   * Compute a new `scrollTop` for a sidebar container so `itemRect` stays comfortably
   * within view without scrolling the main viewport. Returns `null` if already visible.
   */
  function computeSidebarScrollTop(containerRect, itemRect, currentScrollTop, options = {}) {
    if (!containerRect || !itemRect || !Number.isFinite(currentScrollTop)) return null;
    if (!Number.isFinite(containerRect.height) || containerRect.height <= 0) return null;
    if (!Number.isFinite(itemRect.height) || itemRect.height <= 0) return null;

    const rawPad = Number.isFinite(options.padding) ? Math.max(0, options.padding) : 48;
    const pad = Math.min(rawPad, Math.floor(containerRect.height / 3));
    const safeTop = containerRect.top + pad;
    const safeBottom = containerRect.bottom - pad;

    if (itemRect.top >= safeTop && itemRect.bottom <= safeBottom) {
      return null;
    }

    if (options.center) {
      const offset = itemRect.top - containerRect.top - (containerRect.height - itemRect.height) / 2;
      return Math.max(0, Math.round(currentScrollTop + offset));
    }

    if (itemRect.top < safeTop) {
      return Math.max(0, Math.round(currentScrollTop - (safeTop - itemRect.top)));
    }

    return Math.max(0, Math.round(currentScrollTop + (itemRect.bottom - safeBottom)));
  }

  /**
   * Compute how many ordered top-level nav items fit next to the fixed Home link.
   * When even one item overflows, space for `moreWidth` (+ `gap`) is reserved so
   * later items cleanly fold into the expandable menu in their original order.
   */
  function computeVisibleNavCount(availableWidth, fixedWidth, itemWidths, moreWidth, gap) {
    const widths = Array.isArray(itemWidths) ? itemWidths : [];
    const n = widths.length;
    if (n === 0) return 0;

    const avail = Number.isFinite(availableWidth) ? Math.max(0, availableWidth) : 0;
    const fixed = Number.isFinite(fixedWidth) ? Math.max(0, fixedWidth) : 0;
    const more = Number.isFinite(moreWidth) ? Math.max(0, moreWidth) : 0;
    const stepGap = Number.isFinite(gap) ? Math.max(0, gap) : 0;

    let totalAll = fixed;
    for (let i = 0; i < n; i += 1) {
      if (totalAll > 0 || i > 0) totalAll += stepGap;
      totalAll += Math.max(0, widths[i]);
    }
    if (totalAll <= avail + 0.5) {
      return n;
    }

    const budget = avail - more - (more > 0 ? stepGap : 0);
    let used = fixed;
    let visible = 0;
    for (let i = 0; i < n; i += 1) {
      const needed = (used > 0 ? stepGap : 0) + Math.max(0, widths[i]);
      if (used + needed <= budget + 0.5) {
        used += needed;
        visible += 1;
      } else {
        break;
      }
    }
    return visible;
  }

  function defaultMeasureWidth(el) {
    if (!el) return 0;
    if (typeof el.getBoundingClientRect === "function") {
      const rect = el.getBoundingClientRect();
      if (rect && Number.isFinite(rect.width) && rect.width > 0) {
        return Math.ceil(rect.width);
      }
    }
    if (typeof el.offsetWidth === "number" && el.offsetWidth > 0) {
      return el.offsetWidth;
    }
    return 0;
  }

  function defaultReadGap(el, fallback) {
    if (typeof getComputedStyle !== "function" || !el) return fallback;
    try {
      const cs = getComputedStyle(el);
      const raw = cs.columnGap || cs.gap || "";
      const parsed = parseFloat(raw);
      return Number.isFinite(parsed) ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function isItemActive(el) {
    if (!el) return false;
    if (el.classList && typeof el.classList.contains === "function" && el.classList.contains("is-active")) {
      return true;
    }
    if (typeof el.getAttribute === "function") {
      return el.getAttribute("aria-current") === "page" || el.getAttribute("data-active") === "true";
    }
    return false;
  }

  function directChildByTag(parent, tagName) {
    if (!parent || !parent.children) return null;
    const upper = tagName.toUpperCase();
    for (const child of parent.children) {
      if (child && String(child.tagName || "").toUpperCase() === upper) {
        return child;
      }
    }
    return null;
  }

  function compareDomOrder(a, b) {
    if (a === b) return 0;
    if (a && typeof a.compareDocumentPosition === "function") {
      const pos = a.compareDocumentPosition(b);
      if (pos & 4) return -1; // DOCUMENT_POSITION_FOLLOWING
      if (pos & 2) return 1; // DOCUMENT_POSITION_PRECEDING
    }
    return 0;
  }

  function attachSidebarNav(navEl, options = {}) {
    if (!navEl) return null;
    if (navEl.dataset && navEl.dataset.navEnhanced === "true") return null;

    const doc = options.document || (typeof document !== "undefined" ? document : null);
    const win =
      options.window ||
      (typeof window !== "undefined" ? window : { addEventListener() {}, removeEventListener() {} });

    const mode = normalizeExpandMode(
      options.mode !== undefined
        ? options.mode
        : typeof navEl.getAttribute === "function"
          ? navEl.getAttribute("data-nav-expand")
          : "current"
    );

    const loc = win.location || {};
    const currentPathname = normalizePathname(options.pathname || loc.pathname || "/");
    const currentOrigin = options.origin || loc.origin || "https://doxtr.local";

    const listItems = Array.from(navEl.querySelectorAll("li"));
    const liToId = new Map();
    const nodeInfos = [];
    const nodeById = new Map();

    // First pass: assign stable IDs and resolve direct parent/child descriptors.
    for (let i = 0; i < listItems.length; i += 1) {
      const li = listItems[i];
      const id = `nav-${i}`;
      liToId.set(li, id);
    }

    for (let i = 0; i < listItems.length; i += 1) {
      const li = listItems[i];
      const id = liToId.get(li);
      const link = directChildByTag(li, "A");
      const childUl = directChildByTag(li, "UL");
      const parentUl = li.parentNode;
      const parentLi = parentUl && parentUl.parentNode ? parentUl.parentNode : null;
      const parentId = parentLi && liToId.has(parentLi) ? liToId.get(parentLi) : null;
      const info = {
        id,
        li,
        link,
        childUl,
        parentId,
        hasChildren: Boolean(childUl),
        toggleBtn: null,
      };
      nodeInfos.push(info);
      nodeById.set(id, info);
    }

    function setNodeExpanded(node, expanded, manual = false) {
      if (!node || !node.hasChildren) return;
      const isExp = Boolean(expanded);
      if (node.li.dataset) {
        node.li.dataset.expanded = isExp ? "true" : "false";
        if (manual) {
          node.li.dataset.doxtrManualToggle = "true";
        }
      } else {
        node.li.setAttribute("data-expanded", isExp ? "true" : "false");
        if (manual) node.li.setAttribute("data-doxtr-manual-toggle", "true");
      }
      if (node.toggleBtn) {
        const title = node.link && node.link.textContent ? node.link.textContent.trim() : "section";
        node.toggleBtn.setAttribute("aria-expanded", String(isExp));
        node.toggleBtn.setAttribute(
          "aria-label",
          isExp ? `Collapse ${title}` : `Expand ${title}`
        );
      }
    }

    // Second pass: wrap link + inject expand/collapse chevron button for expandable branches.
    const canCreate = doc && typeof doc.createElement === "function";
    for (const node of nodeInfos) {
      if (!node.hasChildren || !node.link || !canCreate) continue;
      if (node.link.parentNode && node.link.parentNode.classList && node.link.parentNode.classList.contains("doxtr-nav-row")) {
        continue;
      }

      const row = doc.createElement("div");
      row.className = "doxtr-nav-row";
      node.li.insertBefore(row, node.link);
      row.appendChild(node.link);

      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "doxtr-nav-toggle";
      btn.setAttribute("aria-expanded", "false");
      const title = node.link.textContent ? node.link.textContent.trim() : "section";
      btn.setAttribute("aria-label", `Expand ${title}`);

      const icon = doc.createElement("span");
      icon.className = "doxtr-nav-chevron";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = "\u203A";
      btn.appendChild(icon);

      btn.addEventListener("click", (event) => {
        if (event && typeof event.stopPropagation === "function") event.stopPropagation();
        const currentlyOpen =
          (node.li.dataset && node.li.dataset.expanded === "true") ||
          node.li.getAttribute("data-expanded") === "true";
        setNodeExpanded(node, !currentlyOpen, true);
      });

      row.appendChild(btn);
      node.toggleBtn = btn;
    }

    // Identify the deepest page-level current node marked by Sphinx (`a.current` or `li.current`).
    let pageCurrentNode = null;
    for (const node of nodeInfos) {
      if (node.link && node.link.classList && node.link.classList.contains("current")) {
        pageCurrentNode = node;
      }
    }
    if (!pageCurrentNode) {
      for (const node of nodeInfos) {
        if (node.li.classList && node.li.classList.contains("current")) {
          pageCurrentNode = node;
        }
      }
    }

    // Index all in-page fragment links (e.g. `#sec-1-1` or `index.html#document-part_a/ch1`).
    const sectionTargets = [];
    const targetByFrag = new Map();
    for (const node of nodeInfos) {
      if (!node.link) continue;
      const href = typeof node.link.getAttribute === "function" ? node.link.getAttribute("href") : "";
      const frag = extractInPageFragment(href, currentPathname, { origin: currentOrigin });
      if (!frag) continue;
      const targetEl = doc && typeof doc.getElementById === "function" ? doc.getElementById(frag) : null;
      if (!targetEl) continue;
      const entry = { id: frag, node, targetEl };
      sectionTargets.push(entry);
      if (!targetByFrag.has(frag)) {
        targetByFrag.set(frag, entry);
      }
    }
    sectionTargets.sort((a, b) => compareDomOrder(a.targetEl, b.targetEl));

    const scrollContainer =
      options.scrollContainer ||
      (typeof navEl.closest === "function"
        ? navEl.closest(".doxtr-sidebar-inner, .doxtr-drawer-panel")
        : null);

    function scrollActiveIntoContainer(linkEl, center) {
      if (!scrollContainer || !linkEl) return;
      if (
        typeof scrollContainer.getBoundingClientRect !== "function" ||
        typeof linkEl.getBoundingClientRect !== "function"
      ) {
        return;
      }
      const nextTop = computeSidebarScrollTop(
        scrollContainer.getBoundingClientRect(),
        linkEl.getBoundingClientRect(),
        Number(scrollContainer.scrollTop || 0),
        { center: Boolean(center) }
      );
      if (nextTop !== null) {
        scrollContainer.scrollTop = nextTop;
      }
    }

    let lastActiveId = null;

    function applyState(activeNode, { centerScroll = false, respectManual = true } = {}) {
      const effectiveActive = activeNode || pageCurrentNode || null;
      const pageCurrentId = pageCurrentNode ? pageCurrentNode.id : null;
      const activeId = effectiveActive ? effectiveActive.id : null;

      const expandedSet = computeExpandedBranches(nodeInfos, mode, pageCurrentId, activeId);

      for (const node of nodeInfos) {
        node.li.classList.remove("is-ancestor");
        if (node.link) {
          node.link.classList.remove("is-active", "is-current-page");
          if (typeof node.link.removeAttribute === "function") {
            node.link.removeAttribute("aria-current");
          }
        }
        if (node.hasChildren) {
          const isManual =
            respectManual &&
            ((node.li.dataset && node.li.dataset.doxtrManualToggle === "true") ||
              node.li.getAttribute("data-doxtr-manual-toggle") === "true");
          if (!isManual) {
            setNodeExpanded(node, expandedSet.has(node.id), false);
          }
        }
      }

      if (pageCurrentNode && pageCurrentNode.link) {
        pageCurrentNode.link.classList.add("is-current-page");
      }

      if (effectiveActive && effectiveActive.link) {
        effectiveActive.link.classList.add("is-active");
        const isExactPageNode = Boolean(pageCurrentNode && effectiveActive === pageCurrentNode);
        effectiveActive.link.setAttribute("aria-current", isExactPageNode ? "page" : "location");

        let curParentId = effectiveActive.parentId;
        const seenAnc = new Set();
        while (curParentId && nodeById.has(curParentId) && !seenAnc.has(curParentId)) {
          seenAnc.add(curParentId);
          const anc = nodeById.get(curParentId);
          anc.li.classList.add("is-ancestor");
          curParentId = anc.parentId;
        }
      }

      const activeChanged = activeId !== lastActiveId;
      lastActiveId = activeId;
      if ((activeChanged || centerScroll) && effectiveActive && effectiveActive.link) {
        scrollActiveIntoContainer(effectiveActive.link, centerScroll);
      }
    }

    function readActivationOffset() {
      if (Number.isFinite(options.activationOffset)) return options.activationOffset;
      if (doc && typeof doc.querySelector === "function") {
        const header = doc.querySelector(".doxtr-header");
        if (header && typeof header.getBoundingClientRect === "function") {
          const rect = header.getBoundingClientRect();
          if (rect && Number.isFinite(rect.height) && rect.height > 0) {
            return Math.round(rect.height + 36);
          }
        }
      }
      return 96;
    }

    function isScrolledToBottom() {
      if (typeof options.isAtBottom === "function") return Boolean(options.isAtBottom());
      const docEl = doc && doc.documentElement;
      if (!docEl || !Number.isFinite(win.scrollY) || !Number.isFinite(win.innerHeight)) return false;
      const scrollHeight = Number(docEl.scrollHeight || 0);
      return scrollHeight > win.innerHeight + 20 && win.scrollY + win.innerHeight >= scrollHeight - 6;
    }

    function measureHeadings() {
      if (typeof options.measureHeadings === "function") {
        return options.measureHeadings(sectionTargets);
      }
      const list = [];
      for (const entry of sectionTargets) {
        if (typeof entry.targetEl.getBoundingClientRect === "function") {
          const rect = entry.targetEl.getBoundingClientRect();
          if (rect && Number.isFinite(rect.top)) {
            list.push({ id: entry.id, top: rect.top });
          }
        }
      }
      return list;
    }

    function syncFromViewport({ centerScroll = false, preferHash = false } = {}) {
      let matchedNode = null;
      const rawHash = (win.location && win.location.hash) || "";
      if (preferHash && rawHash.length > 1) {
        const hashFrag = decodeFragment(rawHash.slice(rawHash.lastIndexOf("#") + 1));
        const byHash = targetByFrag.get(hashFrag);
        if (byHash) {
          matchedNode = byHash.node;
        }
      }

      if (!matchedNode && sectionTargets.length > 0) {
        const matchedFrag = findActiveHeadingId(
          measureHeadings(),
          readActivationOffset(),
          isScrolledToBottom()
        );
        if (matchedFrag && targetByFrag.has(matchedFrag)) {
          matchedNode = targetByFrag.get(matchedFrag).node;
        }
      }

      const nextNode = matchedNode || pageCurrentNode || null;
      const nextId = nextNode ? nextNode.id : null;
      if (nextId === lastActiveId && !centerScroll) {
        return;
      }
      applyState(nextNode, { centerScroll, respectManual: true });
    }

    let rafId = null;
    function scheduleSync() {
      if (typeof win.requestAnimationFrame === "function") {
        if (rafId !== null && typeof win.cancelAnimationFrame === "function") {
          win.cancelAnimationFrame(rafId);
        }
        rafId = win.requestAnimationFrame(() => {
          rafId = null;
          syncFromViewport({ centerScroll: false, preferHash: false });
        });
      } else {
        syncFromViewport({ centerScroll: false, preferHash: false });
      }
    }

    const onHashChange = () => syncFromViewport({ centerScroll: false, preferHash: true });
    const onPageShow = () => {
      const hasHash = Boolean(win.location && win.location.hash && win.location.hash.length > 1);
      syncFromViewport({ centerScroll: true, preferHash: hasHash });
    };

    if (typeof win.addEventListener === "function") {
      win.addEventListener("scroll", scheduleSync, { passive: true });
      win.addEventListener("resize", scheduleSync);
      win.addEventListener("hashchange", onHashChange);
      win.addEventListener("pageshow", onPageShow);
    }

    // Center active item when mobile drawer opens (container transitions from hidden to visible).
    const drawerOpenBtn =
      doc && typeof navEl.closest === "function" && navEl.closest("#doxtr-mobile-drawer")
        ? doc.querySelector("[data-doxtr-open-drawer]")
        : null;
    const onDrawerOpen = () => {
      const raf = typeof win.requestAnimationFrame === "function" ? win.requestAnimationFrame : (fn) => fn();
      raf(() => {
        const activeNode = lastActiveId ? nodeById.get(lastActiveId) : pageCurrentNode;
        if (activeNode && activeNode.link) {
          scrollActiveIntoContainer(activeNode.link, true);
        }
      });
    };
    if (drawerOpenBtn && typeof drawerOpenBtn.addEventListener === "function") {
      drawerOpenBtn.addEventListener("click", onDrawerOpen);
    }

    if (navEl.dataset) {
      navEl.dataset.navEnhanced = "true";
    } else {
      navEl.setAttribute("data-nav-enhanced", "true");
    }

    const initialHasHash = Boolean(win.location && win.location.hash && win.location.hash.length > 1);
    applyState(pageCurrentNode, { centerScroll: true, respectManual: false });
    if (sectionTargets.length > 0 || initialHasHash) {
      syncFromViewport({ centerScroll: true, preferHash: initialHasHash });
    }

    return {
      sync: (opts) => syncFromViewport(opts),
      getMode: () => mode,
      getActiveId: () => lastActiveId,
      expandAll: () => {
        for (const node of nodeInfos) {
          if (node.hasChildren) setNodeExpanded(node, true, true);
        }
      },
      collapseToCurrent: () => {
        for (const node of nodeInfos) {
          if (node.li.dataset) delete node.li.dataset.doxtrManualToggle;
        }
        const activeNode = lastActiveId ? nodeById.get(lastActiveId) : pageCurrentNode;
        applyState(activeNode, { centerScroll: false, respectManual: false });
      },
      destroy() {
        if (rafId !== null && typeof win.cancelAnimationFrame === "function") {
          win.cancelAnimationFrame(rafId);
        }
        if (typeof win.removeEventListener === "function") {
          win.removeEventListener("scroll", scheduleSync);
          win.removeEventListener("resize", scheduleSync);
          win.removeEventListener("hashchange", onHashChange);
          win.removeEventListener("pageshow", onPageShow);
        }
        if (drawerOpenBtn && typeof drawerOpenBtn.removeEventListener === "function") {
          drawerOpenBtn.removeEventListener("click", onDrawerOpen);
        }
      },
    };
  }

  function attachTopNavOverflow(navEl, options = {}) {
    if (!navEl) return null;
    const listEl = navEl.querySelector("[data-doxtr-top-nav-list]");
    const moreWrap = navEl.querySelector("[data-doxtr-top-nav-more]");
    const moreBtn = navEl.querySelector("[data-doxtr-top-nav-more-btn]");
    const dropdownEl = navEl.querySelector("[data-doxtr-top-nav-dropdown]");
    if (!listEl || !moreWrap || !moreBtn || !dropdownEl) return null;

    const homeEl = listEl.querySelector(".doxtr-top-nav-home");
    const items = Array.from(listEl.querySelectorAll("[data-doxtr-top-nav-item]"));
    if (items.length === 0) {
      moreWrap.hidden = true;
      dropdownEl.hidden = true;
      return {
        update() {},
        openMenu() {},
        closeMenu() {},
        destroy() {},
      };
    }

    const measureWidth = options.measureWidth || defaultMeasureWidth;
    const readGap = options.readGap || defaultReadGap;
    let isOpen = false;
    let rafId = null;

    function getMenuItems() {
      return Array.from(dropdownEl.querySelectorAll("[data-doxtr-top-nav-item]"));
    }

    function openMenu(focusFirst) {
      if (moreWrap.hidden) return;
      isOpen = true;
      dropdownEl.hidden = false;
      moreBtn.setAttribute("aria-expanded", "true");
      if (focusFirst) {
        const menuItems = getMenuItems();
        if (menuItems.length && typeof menuItems[0].focus === "function") {
          menuItems[0].focus();
        }
      }
    }

    function closeMenu(returnFocus) {
      if (!isOpen && dropdownEl.hidden) return;
      isOpen = false;
      dropdownEl.hidden = true;
      moreBtn.setAttribute("aria-expanded", "false");
      if (returnFocus && typeof moreBtn.focus === "function") {
        moreBtn.focus();
      }
    }

    function update() {
      // Restore all items into the primary bar first to measure natural widths.
      items.forEach((item) => {
        if (typeof item.removeAttribute === "function") {
          item.removeAttribute("role");
        }
        listEl.appendChild(item);
      });

      const availableWidth = measureWidth(navEl);
      if (availableWidth <= 0) {
        moreWrap.hidden = true;
        moreBtn.classList.remove("has-active");
        closeMenu(false);
        return;
      }

      const wasMoreHidden = Boolean(moreWrap.hidden);
      if (wasMoreHidden) {
        moreWrap.hidden = false;
        if (moreWrap.style) moreWrap.style.visibility = "hidden";
      }
      const moreWidth = measureWidth(moreWrap);
      if (moreWrap.style) moreWrap.style.visibility = "";
      if (wasMoreHidden) {
        moreWrap.hidden = true;
      }

      const gap = readGap(listEl, 4);
      const fixedWidth = homeEl ? measureWidth(homeEl) : 0;
      const itemWidths = items.map((item) => measureWidth(item));

      const visibleCount = computeVisibleNavCount(
        availableWidth,
        fixedWidth,
        itemWidths,
        moreWidth,
        gap
      );

      if (visibleCount >= items.length) {
        moreWrap.hidden = true;
        moreBtn.classList.remove("has-active");
        closeMenu(false);
        return;
      }

      const overflowItems = items.slice(visibleCount);
      overflowItems.forEach((item) => {
        if (typeof item.setAttribute === "function") {
          item.setAttribute("role", "menuitem");
        }
        dropdownEl.appendChild(item);
      });

      moreWrap.hidden = false;
      const anyActiveOverflow = overflowItems.some(isItemActive);
      moreBtn.classList.toggle("has-active", anyActiveOverflow);
    }

    function scheduleUpdate() {
      if (typeof requestAnimationFrame === "function") {
        if (rafId !== null && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(rafId);
        }
        rafId = requestAnimationFrame(() => {
          rafId = null;
          update();
        });
      } else {
        update();
      }
    }

    const onMoreBtnClick = (event) => {
      if (event && typeof event.stopPropagation === "function") {
        event.stopPropagation();
      }
      if (isOpen) {
        closeMenu(false);
      } else {
        openMenu(false);
      }
    };

    const onMoreBtnKeydown = (event) => {
      if (!event) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        openMenu(true);
      } else if (event.key === "Escape" && isOpen) {
        if (typeof event.preventDefault === "function") event.preventDefault();
        closeMenu(true);
      }
    };

    const onDropdownKeydown = (event) => {
      if (!event) return;
      const menuItems = getMenuItems();
      if (!menuItems.length) return;
      const activeTarget =
        event.target && typeof event.target.closest === "function"
          ? event.target.closest("[data-doxtr-top-nav-item]")
          : event.target;
      const idx = menuItems.indexOf(activeTarget);

      if (event.key === "Escape") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        closeMenu(true);
        return;
      }
      if (event.key === "ArrowDown") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        const nextIdx = idx < 0 ? 0 : (idx + 1) % menuItems.length;
        if (typeof menuItems[nextIdx].focus === "function") menuItems[nextIdx].focus();
        return;
      }
      if (event.key === "ArrowUp") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        const prevIdx = idx <= 0 ? menuItems.length - 1 : idx - 1;
        if (typeof menuItems[prevIdx].focus === "function") menuItems[prevIdx].focus();
        return;
      }
      if (event.key === "Home") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        if (typeof menuItems[0].focus === "function") menuItems[0].focus();
        return;
      }
      if (event.key === "End") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        const last = menuItems[menuItems.length - 1];
        if (typeof last.focus === "function") last.focus();
      }
    };

    const onDropdownClick = (event) => {
      const target =
        event && event.target && typeof event.target.closest === "function"
          ? event.target.closest("a")
          : event && event.target;
      if (target) {
        closeMenu(false);
      }
    };

    const doc = options.document || (typeof document !== "undefined" ? document : null);
    const win = options.window || (typeof window !== "undefined" ? window : null);

    const onDocClick = (event) => {
      if (!isOpen || !event) return;
      if (typeof moreWrap.contains === "function" && moreWrap.contains(event.target)) return;
      closeMenu(false);
    };

    const onDocFocusIn = (event) => {
      if (!isOpen || !event) return;
      if (typeof moreWrap.contains === "function" && moreWrap.contains(event.target)) return;
      closeMenu(false);
    };

    moreBtn.addEventListener("click", onMoreBtnClick);
    moreBtn.addEventListener("keydown", onMoreBtnKeydown);
    dropdownEl.addEventListener("keydown", onDropdownKeydown);
    dropdownEl.addEventListener("click", onDropdownClick);
    if (doc && typeof doc.addEventListener === "function") {
      doc.addEventListener("click", onDocClick);
      doc.addEventListener("focusin", onDocFocusIn);
    }

    let resizeObserver = null;
    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(scheduleUpdate);
      resizeObserver.observe(navEl);
      if (navEl.parentElement) {
        resizeObserver.observe(navEl.parentElement);
      }
    }

    const onResize = () => scheduleUpdate();
    const onLayoutChange = () => scheduleUpdate();
    if (win && typeof win.addEventListener === "function") {
      win.addEventListener("resize", onResize);
      win.addEventListener("doxtr:layoutchange", onLayoutChange);
    }

    if (doc && doc.fonts && doc.fonts.ready && typeof doc.fonts.ready.then === "function") {
      doc.fonts.ready.then(() => scheduleUpdate()).catch(() => {});
    }

    update();

    return {
      update,
      openMenu,
      closeMenu,
      destroy() {
        if (rafId !== null && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(rafId);
        }
        if (resizeObserver) resizeObserver.disconnect();
        if (win && typeof win.removeEventListener === "function") {
          win.removeEventListener("resize", onResize);
          win.removeEventListener("doxtr:layoutchange", onLayoutChange);
        }
        if (doc && typeof doc.removeEventListener === "function") {
          doc.removeEventListener("click", onDocClick);
          doc.removeEventListener("focusin", onDocFocusIn);
        }
      },
    };
  }

  return {
    normalizeExpandMode,
    extractInPageFragment,
    findActiveHeadingId,
    computeExpandedBranches,
    computeSidebarScrollTop,
    attachSidebarNav,
    computeVisibleNavCount,
    attachTopNavOverflow,
  };
});
