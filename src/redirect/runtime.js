// @ts-check
// The redirect runtime. These functions are serialized with `Function#toString`
// and shipped inside filter lists and the userscript, so each one must stay
// self-contained: no imports, no references to module scope other than each
// other by name.

/**
 * @typedef {{ from: string, to: string }} Redirect
 * @typedef {{ when: string, click: string, selected: string }} Select
 * @typedef {{ redirects: Redirect[], select: Select[], singleVideo?: {path: string, viewer?: string} }} HostConfig
 */

/**
 * Where an algorithmic URL should lead instead, or null to stay.
 * @param {string} path pathname + search of the current page
 * @param {Redirect[]} redirects
 * @returns {string | null}
 */
export function intentionalResolve(path, redirects) {
  for (const redirect of redirects) {
    const match = new RegExp(redirect.from).exec(path);
    if (!match) continue;
    const to = redirect.to.replace(/\$(\d)/g, (_, i) => match[Number(i)] ?? "");
    return to === path ? null : to;
  }
  return null;
}

/**
 * Keep vertical navigation in a reel viewer on the shared video. Comment panes
 * retain native scrolling and text controls keep their own keyboard behavior.
 * @param {{path: string, viewer?: string} | undefined} config
 * @param {Window & typeof globalThis} win
 */
export function intentionalSingleVideo(config, win) {
  const route = config && new RegExp(config.path);
  /** @param {Element} el */
  const findViewer = (el) => {
    const doc = win.document;
    if (route?.test(win.location.pathname)) {
      const selector = config?.viewer;
      if (!selector || selector === "*") return doc.body;
      // Apps can leave an old viewer mounted and hidden after navigating away.
      const viewer =
        el.closest(selector) ||
        Array.from(doc.querySelectorAll(selector)).find((node) => node.getClientRects().length > 0);
      if (viewer) return viewer;
    }
    if (doc.fullscreenElement?.querySelector("video")) return doc.fullscreenElement;
    // A site can open its vertical player in place, without changing the URL.
    // Require a video in a snap-aligned card inside a vertically snapping scroller.
    let card = false;
    let node =
      el === doc.body || el === doc.documentElement
        ? doc.elementFromPoint(win.innerWidth / 2, win.innerHeight / 2)
        : el;
    for (; node; node = node.parentElement) {
      const style = win.getComputedStyle(node);
      if (
        card &&
        /^(y|block) (mandatory|proximity)$/.test(style.scrollSnapType) &&
        node.scrollHeight > node.clientHeight
      )
        return node;
      if (!card && style.scrollSnapAlign !== "none" && (node.matches("video") || node.querySelector("video")))
        card = true;
    }
    return null;
  };
  const options = { capture: true, passive: false };
  /** @param {Event} event */
  const guard = (event) => {
    const target = event.target;
    const el = target instanceof win.Element ? target : win.document.body;
    if (!el) return;
    const viewer = findViewer(el);
    // A shared photo post can use the same vertical viewer with only pictures.
    // A whole-page fallback must still wait for a video before capturing input.
    const player =
      viewer?.querySelector("video") ??
      (viewer && viewer !== win.document.body ? viewer.querySelector("img") : null);
    if (!viewer || !player) return;
    if (
      el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"]')
    )
      return;
    // Let a pane scroll its comments, including with the keyboard. Keep the
    // same input away from the site's document-level next-card handlers.
    /** @type {Element | null} */
    let pane = el;
    for (; pane && pane !== win.document.body; pane = pane.parentElement) {
      if (
        pane.scrollHeight > pane.clientHeight &&
        /^(auto|scroll)$/.test(win.getComputedStyle(pane).overflowY) &&
        !pane.contains(player)
      ) {
        // The browser may chain unused scroll distance into the next card at
        // either end of a short comment thread.
        if (pane instanceof win.HTMLElement && win.getComputedStyle(pane).overscrollBehaviorY === "auto")
          pane.style.overscrollBehaviorY = "contain";
        event.stopImmediatePropagation();
        return;
      }
    }
    if (!viewer.contains(el) && el !== win.document.body && el !== win.document.documentElement) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  win.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) guard(e);
    },
    options,
  );
  win.addEventListener(
    "keydown",
    (e) => {
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        ["ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(e.key)
      )
        guard(e);
    },
    options,
  );
  /** @type {{x: number, y: number} | undefined} */
  let start;
  win.addEventListener(
    "touchstart",
    (e) => {
      const point = e.touches[0];
      start = point && e.touches.length === 1 ? { x: point.clientX, y: point.clientY } : undefined;
    },
    { capture: true, passive: true },
  );
  /** @param {TouchEvent} e */
  const swipe = (e) => {
    const point = e.changedTouches[0];
    if (start && point && e.touches.length <= 1) {
      const dy = Math.abs(point.clientY - start.y);
      if (dy > 8 && dy > Math.abs(point.clientX - start.x)) guard(e);
    }
    if (e.type === "touchend") start = undefined;
  };
  win.addEventListener("touchmove", swipe, options);
  win.addEventListener("touchend", swipe, options);
  win.addEventListener(
    "touchcancel",
    () => {
      start = undefined;
    },
    true,
  );
  // Some mobile players handle Pointer Events instead of Touch Events.
  /** @type {{id: number, x: number, y: number} | undefined} */
  let pointer;
  win.addEventListener(
    "pointerdown",
    (e) => {
      pointer =
        e.pointerType === "touch" && e.isPrimary
          ? { id: e.pointerId, x: e.clientX, y: e.clientY }
          : undefined;
    },
    true,
  );
  /** @param {PointerEvent} e */
  const drag = (e) => {
    if (!pointer || pointer.id !== e.pointerId) return;
    const dy = Math.abs(e.clientY - pointer.y);
    if (dy > 8 && dy > Math.abs(e.clientX - pointer.x)) guard(e);
    if (e.type === "pointerup") pointer = undefined;
  };
  win.addEventListener("pointermove", drag, options);
  win.addEventListener("pointerup", drag, options);
  win.addEventListener(
    "pointercancel",
    () => {
      pointer = undefined;
    },
    true,
  );
}

/**
 * Applies a host's config now and on every later in-app navigation.
 * @param {HostConfig} config
 * @param {Window & typeof globalThis} win
 */
export function intentionalRun(config, win) {
  intentionalSingleVideo(config.singleVideo, win);
  const doc = win.document;
  let lastClick = 0;
  let pending = false;

  /* If a site sends us back where we came from (e.g. it rewrites the target URL),
     stop after 3 redirects in 10 seconds instead of reloading forever. */
  const allowRedirect = () => {
    try {
      const key = "intentional:redirects";
      const now = Date.now();
      const recent = JSON.parse(win.sessionStorage.getItem(key) || "[]").filter(
        (/** @type {number} */ t) => now - t < 10000,
      );
      if (recent.length >= 3) return false;
      recent.push(now);
      win.sessionStorage.setItem(key, JSON.stringify(recent));
    } catch {
      /* No sessionStorage (sandboxed frame): redirect anyway. */
    }
    return true;
  };

  const check = () => {
    pending = false;
    const path = win.location.pathname + win.location.search;
    const to = intentionalResolve(path, config.redirects);
    if (to !== null) {
      if (allowRedirect()) win.location.replace(to);
      return;
    }
    for (const select of config.select) {
      if (!new RegExp(select.when).test(path) || doc.querySelector(select.selected)) continue;
      const tab = doc.querySelector(select.click);
      const now = Date.now();
      if (tab instanceof win.HTMLElement && now - lastClick > 1000) {
        lastClick = now;
        tab.click();
      }
    }
  };
  const schedule = () => {
    if (pending) return;
    pending = true;
    win.setTimeout(check, 50);
  };

  for (const method of /** @type {const} */ (["pushState", "replaceState"])) {
    const original = win.history[method];
    win.history[method] = function (...args) {
      const result = original.apply(this, args);
      check();
      return result;
    };
  }
  win.addEventListener("popstate", check);
  if (config.select.length > 0) {
    new win.MutationObserver(schedule).observe(doc, { childList: true, subtree: true });
  }
  win.setInterval(check, 1000);
  check();
}

/**
 * uBO entry points (scriptlets loaded through `userResourcesLocation`). Each
 * filter registers one redirect (with its position in site.yaml, since uBO
 * doesn't keep filter order) or one tab selection; the first one starts the
 * runtime once every filter of the page had a chance to register.
 * @param {string} kind
 * @param {string[]} args
 * @param {string} hosts
 */
export function intentionalRegister(kind, args, hosts) {
  const key = Symbol.for("intentional");
  /** @type {any} */
  const win = window;
  // uBO's domain filters include subdomains. Routes in site.yaml belong to exact hosts.
  if (hosts && !hosts.split("|").includes(win.location.hostname)) return;
  if (!win[key]) win[key] = { redirects: [], select: [], ordered: [] };
  /** @type {HostConfig & { started?: boolean, ordered: [number, Redirect][] }} */
  const state = win[key];
  if (kind === "redirect") {
    state.ordered.push([Number(args[0]), { from: args[1] ?? "", to: args[2] ?? "" }]);
  }
  if (kind === "single-video") state.singleVideo = { path: args[0] ?? "", viewer: args[1] };
  if (kind === "select") {
    state.select.push({ when: args[0] ?? "", click: args[1] ?? "", selected: args[2] ?? "" });
  }
  if (state.started) return;
  state.started = true;
  queueMicrotask(() => {
    state.redirects = state.ordered.sort((a, b) => a[0] - b[0]).map(([, redirect]) => redirect);
    intentionalRun(state, win);
  });
}
