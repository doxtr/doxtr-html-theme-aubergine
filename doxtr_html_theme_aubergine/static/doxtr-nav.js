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
    });
  }
})(typeof window !== "undefined" ? window : globalThis, () => {
  "use strict";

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
    computeVisibleNavCount,
    attachTopNavOverflow,
  };
});
