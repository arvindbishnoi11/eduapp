/**
 * History-API router with layout shells and route guards.
 * Cloudflare Pages serves every path through `_redirects`, so deep links such as
 * /batches/abc_123 work on a hard refresh.
 */
import { h, clear, mount } from "./dom.js";
import { animateCounters } from "./anim.js";

const routes = [];
const shells = new Map();
let currentLayout = null;
let currentShell = null;
let currentCleanup = null;
let appRoot = null;

export function setAppRoot(el) { appRoot = el; }

export function registerRoute(route) {
  routes.push(route);
  return route;
}

export function registerRoutes(list) {
  list.forEach(registerRoute);
}

export function setShellFactory(layout, factory) {
  shells.set(layout, factory);
}

/** Match a pathname against the registered routes. */
export function matchRoute(pathname) {
  const segments = pathname.split("/").filter(Boolean);
  for (const route of routes) {
    const pattern = route.path.split("/").filter(Boolean);
    if (pattern.length !== segments.length && !route.path.includes("*")) continue;
    const params = {};
    let matched = true;
    for (let i = 0; i < pattern.length; i++) {
      const token = pattern[i];
      if (token.startsWith(":")) params[token.slice(1)] = decodeURIComponent(segments[i] || "");
      else if (token === "*") break;
      else if (token !== segments[i]) { matched = false; break; }
    }
    if (matched) return { route, params };
  }
  return null;
}

export function currentPath() {
  return location.pathname + location.search;
}

export function navigate(path, { replace = false } = {}) {
  if (replace) history.replaceState({}, "", path);
  else history.pushState({}, "", path);
  return render();
}

function parseQuery(search) {
  return Object.fromEntries(new URLSearchParams(search || ""));
}

let renderToken = 0;

/** Lightweight skeleton shown only when a route takes longer than a blink. */
function loadingNode() {
  return h("div", { class: "stack gap-16 skeleton-page", "aria-busy": "true", "aria-label": "Loading" },
    h("div", { class: "skeleton", style: "height:34px;width:min(320px,60%)" }),
    h("div", { class: "skeleton", style: "height:14px;width:min(420px,80%);margin-top:-6px" }),
    h("div", { class: "skeleton-grid" },
      ...Array.from({ length: 4 }, () => h("div", { class: "skeleton sk-card" }))
    ),
    h("div", { class: "skeleton", style: "height:220px;border-radius:18px" })
  );
}

export async function render() {
  if (!appRoot) return;
  const token = ++renderToken;
  const path = location.pathname;
  const query = parseQuery(location.search);
  const found = matchRoute(path);
  const notFound = () => h("div", { class: "content-narrow" },
    h("div", { class: "empty", style: "margin-top:60px" },
      h("div", { class: "empty-icon" }, "404"),
      h("b", { text: "Page not found" }),
      h("p", { text: "That link does not exist or the content was removed." }),
      h("a", { class: "btn btn-primary", href: "/dashboard" }, "Back to dashboard")
    )
  );

  if (!found) { paint("none", notFound(), {}, {}, null); return; }

  const { route, params } = found;

  // Guards run through a hook registered by main.js so auth state stays centralised.
  if (typeof routeGuard === "function") {
    const verdict = await routeGuard(route, params, query);
    if (token !== renderToken) return; // a newer navigation won the race
    // A guard may either redirect (string) or return a node to paint as-is —
    // used for the "backend unavailable" screen, which must stay on the URL.
    if (verdict && typeof verdict === "object" && verdict.node) {
      paint(route.layout || "none", verdict.node, params, query, route);
      return;
    }
    if (typeof verdict === "string" && verdict) { navigate(verdict, { replace: true }); return; }
  }

  const layout = route.layout || "none";
  let node;
  // Show a skeleton instead of a frozen page when a fetch-backed route is slow.
  const skeletonTimer = setTimeout(() => {
    if (token === renderToken && layout === currentLayout && currentShell) currentShell.mount(loadingNode());
  }, 140);
  try {
    node = await route.render({ params, query, navigate });
  } catch (error) {
    console.error(error);
    node = h("div", { class: "content-narrow" },
      h("div", { class: "empty empty-error", style: "margin-top:60px" },
        h("div", { class: "empty-icon" }, "!"),
        h("b", { text: "Something went wrong" }),
        h("p", { text: error?.message || "This page could not be loaded." }),
        h("button", { class: "btn btn-soft", type: "button", onclick: () => location.reload() }, "Reload page")
      )
    );
  } finally {
    clearTimeout(skeletonTimer);
  }
  // Never paint a response that arrived after the user already moved on.
  if (token !== renderToken) return;
  paint(layout, node, params, query, route);
}

function paint(layout, node, params, query, route) {
  if (layout !== currentLayout || !currentShell) {
    if (currentCleanup) { try { currentCleanup(); } catch { /* ignore */ } currentCleanup = null; }
    clear(appRoot);
    const factory = shells.get(layout);
    currentShell = factory ? factory() : { el: appRoot, mount: n => mount(appRoot, n), update: () => {} };
    if (factory) appRoot.appendChild(currentShell.el);
    currentLayout = layout;
  }
  currentShell.mount(node);
  // Every route change animates in; admin pages additionally stagger their blocks.
  if (node && node.nodeType === 1) {
    node.classList.add("page-enter");
    if (layout === "admin") node.classList.add("admin-enter");
  }
  currentShell.update?.({ params, query, route });
  currentCleanup = node?.__cleanup || null;
  document.title = route?.title ? `${route.title} · EasyGame` : "EasyGame — Learn. Practise. Win.";
  window.scrollTo({ top: 0, behavior: "auto" });
  if (node && node.nodeType === 1) animateCounters(node);
  const main = document.getElementById("main");
  if (main) main.setAttribute("tabindex", "-1");
}

let routeGuard = null;
export function setRouteGuard(fn) { routeGuard = fn; }

export function startRouter() {
  window.addEventListener("popstate", render);
  document.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target.closest("a[href]");
    if (!anchor) return;
    const href = anchor.getAttribute("href");
    if (!href || !href.startsWith("/") || href.startsWith("//") || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
    event.preventDefault();
    navigate(href);
  });
  return render();
}

export { currentShell };
