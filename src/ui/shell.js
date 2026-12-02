/**
 * Application shells: public marketing layout, auth layout, student app shell,
 * admin shell and a bare container. Each shell is created once per layout and
 * reused while the user stays inside that layout.
 */
import { h, clear, mount } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { avatar } from "../core/format-extra.js";
import { state, profile, stats, levelInfo, session } from "../core/store.js";
import { toggleTheme, currentTheme } from "../core/theme.js";
import { signOut } from "../core/auth.js";
import { navigate } from "../core/router.js";
import { toast } from "../core/toast.js";
import { fmtNumber, firstName } from "../core/format.js";
import { APP_NAME, SUPPORT_EMAIL } from "../config.js";

const STUDENT_NAV = [
  { label: "Main", items: [
    { path: "/dashboard", label: "Home", icon: "home" },
    { path: "/batches", label: "My Batches", icon: "layers" },
    { path: "/explore", label: "Explore", icon: "compass" },
    { path: "/lectures", label: "Lectures", icon: "play-circle" }
  ] },
  { label: "Learn", items: [
    { path: "/tests", label: "Tests", icon: "clipboard" },
    { path: "/results", label: "Results", icon: "trophy" },
    { path: "/leaderboard", label: "Leaderboard", icon: "award" },
    { path: "/achievements", label: "Achievements", icon: "star" }
  ] },
  { label: "You", items: [
    { path: "/profile", label: "My Profile", icon: "user" },
    { path: "/feedback", label: "Feedback", icon: "message" },
    { path: "/settings", label: "Settings", icon: "settings" }
  ] }
];

const ADMIN_ICONS = {
  overview: "grid", students: "users", batches: "layers", series: "book", lectures: "play",
  youtube: "import", tests: "clipboard", questions: "list", results: "trophy", banners: "image",
  notifications: "bell", feedback: "message", codes: "key", analytics: "chart", admins: "shield",
  permissions: "lock", audit: "history", settings: "settings", diagnostics: "activity"
};

export function createPublicShell() {
  const main = h("main", { id: "main", class: "public-main" });
  const el = h("div", { class: "public" },
    h("header", { class: "public-header" },
      h("a", { class: "brand", href: "/", "aria-label": `${APP_NAME} home` },
        h("img", { class: "brand-logo-icon", src: "/favicon.svg?v=3", alt: "", width: "34", height: "34" }),
        h("span", null, "easy", h("span", { class: "brand-accent" }, "game"))
      ),
      h("div", { class: "row gap-8" },
        themeButton(),
        h("a", { class: "btn btn-ghost btn-sm", href: "/login", onclick: event => { event.preventDefault(); navigate("/login"); } }, "Sign in"),
        h("a", { class: "btn btn-primary btn-sm", href: "/signup", onclick: event => { event.preventDefault(); navigate("/signup"); } }, "Get started")
      )
    ),
    main,
    h("footer", { class: "public-footer" },
      h("a", { class: "brand", href: "/" }, h("img", { class: "brand-logo-icon", src: "/favicon.svg?v=3", alt: "", width: "34", height: "34" }), h("span", null, "easy", h("span", { class: "brand-accent" }, "game"))),
      h("div", { class: "footer-links" },
        h("a", { href: "/login", onclick: event => { event.preventDefault(); navigate("/login"); } }, "Sign in"),
        h("a", { href: "/signup", onclick: event => { event.preventDefault(); navigate("/signup"); } }, "Create account"),
        h("a", { href: `mailto:${SUPPORT_EMAIL}` }, "Support")
      ),
      h("span", null, `© ${new Date().getFullYear()} ${APP_NAME}. Keep learning.`)
    )
  );
  return { el, mount: node => mount(main, node), update: () => {} };
}

export function createAuthShell() {
  const wrap = h("div", { class: "auth-wrap" });
  const el = h("div", { class: "auth-layout" },
    h("div", { class: "auth-side", "aria-hidden": "true" },
      h("div", { class: "auth-side-inner" },
        h("a", { class: "brand", href: "/" }, h("img", { class: "brand-logo-icon", src: "/favicon.svg?v=3", alt: "", width: "34", height: "34" }), h("span", null, "easy", h("span", { class: "brand-accent" }, "game"))),
        h("h2", null, "Your next chapter ", h("span", { class: "gradient-text" }, "starts here.")),
        h("p", { class: "muted" }, "Structured batches, lecture series, tests and a progress system that actually reflects the work you put in."),
        h("ul", { class: "auth-points" },
          h("li", null, icon("check", { size: 16 }), "JEE, NEET, Class 11 and Class 12 tracks"),
          h("li", null, icon("check", { size: 16 }), "Earn XP for every minute you genuinely study"),
          h("li", null, icon("check", { size: 16 }), "Tests graded on the server — no fake scores")
        )
      )
    ),
    wrap
  );
  return { el, mount: node => mount(wrap, node), update: () => {} };
}

export function createBareShell() {
  const el = h("div", { class: "bare" });
  const inner = h("main", { id: "main" });
  el.appendChild(inner);
  return { el, mount: node => mount(inner, node), update: () => {} };
}

export function createAppShell() {
  const nav = h("nav", { class: "side-nav", "aria-label": "Main" });
  const sidebarFoot = h("div", { class: "sidebar-foot" });
  const content = h("main", { id: "main", class: "content" });
  const sidebar = h("aside", { class: "sidebar", id: "app-sidebar" });
  const scrim = h("div", { class: "sidebar-scrim hidden" });
  const topTitle = h("h1", { text: "Dashboard" });
  const topSubtitle = h("p", { class: "hidden" });
  const titleEl = h("div", { class: "topbar-title" }, topTitle, topSubtitle);
  const actionsEl = h("div", { class: "topbar-actions" });

  let unreadCount = () => 0;
  let sidebarKey = "";
  let actionsKey = "";

  function isActive(path) {
    const current = location.pathname;
    return current === path || (path !== "/dashboard" && current.startsWith(`${path}/`));
  }

  function featureOn(flag) {
    return (state.session?.featureFlags || {})[flag] !== false;
  }

  function navLink(item, { mobile = false } = {}) {
    return h("a", {
      class: `nav-item ${isActive(item.path) ? "active" : ""}`.trim(),
      href: item.path,
      "data-nav-path": item.path,
      "aria-current": isActive(item.path) ? "page" : undefined
    }, icon(item.icon || "grid", { size: mobile ? 21 : 18 }), h("span", { text: item.label }), item.badge || null);
  }

  function renderNav() {
    clear(nav);
    for (const group of STUDENT_NAV) {
      nav.appendChild(h("div", { class: "nav-label", text: group.label }));
      for (const item of group.items) {
        if (item.path === "/leaderboard" && !featureOn("leaderboard")) continue;
        if (item.path === "/achievements" && !featureOn("achievements")) continue;
        if (item.path === "/tests" && !featureOn("tests")) continue;
        if (item.path === "/feedback" && !featureOn("feedback")) continue;
        nav.appendChild(navLink(item));
      }
    }
    const unread = unreadCount();
    nav.appendChild(h("div", { class: "nav-label", text: "Account" }));
    nav.appendChild(h("a", { class: `nav-item ${isActive("/notifications") ? "active" : ""}`.trim(), href: "/notifications", "data-nav-path": "/notifications" },
      icon("bell"),
      h("span", { text: "Notifications" }),
      unread ? h("i", { class: "nav-count", text: unread > 99 ? "99+" : String(unread) }) : null
    ));
  }

  function renderProfile() {
    const p = profile();
    const s = stats();
    const lvl = levelInfo();
    const sideProfile = h("a", { class: "side-profile", href: "/profile" },
      avatar(p?.name || "Student", { size: 38 }),
      h("div", { class: "grow", style: "min-width:0" },
        h("b", { class: "truncate", text: p?.name || "Student" }),
        h("small", { class: "truncate", text: `${p?.exam || "—"} · ${p?.level || "—"} · ${fmtNumber(s?.totalXp || 0)} XP` })
      )
    );
    const xpMini = h("div", { style: "padding:0 12px 12px" },
      h("div", { class: "row between gap-8 tiny muted", style: "margin-bottom:5px" },
        h("span", { text: `Level ${lvl?.level || 1}` }),
        h("span", { text: `${fmtNumber(lvl?.toNext ?? 0)} XP to next` })
      ),
      h("div", { class: "progress thin" }, h("span", { style: `width:${Math.round((lvl?.progress || 0) * 100)}%` }))
    );
    clear(sidebar);
    sidebar.append(
      h("a", { class: "brand sidebar-brand", href: "/dashboard" }, h("img", { class: "brand-logo-icon", src: "/favicon.svg?v=3", alt: "", width: "34", height: "34" }), h("span", null, "easy", h("span", { class: "brand-accent" }, "game"))),
      sideProfile,
      xpMini,
      nav,
      sidebarFoot
    );
    renderNav();
    renderFoot();
    syncActive();
  }

  function sidebarSignature() {
    const p = profile();
    const s = stats();
    const lvl = levelInfo();
    const flags = ["leaderboard", "achievements", "tests", "feedback"].map(f => (featureOn(f) ? 1 : 0)).join("");
    return [
      p?.name || "", p?.exam || "", p?.level || "", s?.totalXp || 0,
      lvl?.level || 1, Math.round((lvl?.progress || 0) * 100), lvl?.toNext ?? 0,
      unreadCount(), state.session?.isAdmin ? 1 : 0, flags
    ].join("|");
  }

  /** Rebuild the sidebar only when its content actually changed (not per navigation). */
  function ensureSidebar() {
    const next = sidebarSignature();
    if (next === sidebarKey && sidebar.childElementCount) return;
    sidebarKey = next;
    renderProfile();
  }

  function renderFoot() {
    clear(sidebarFoot);
    if (state.session?.isAdmin) {
      sidebarFoot.appendChild(h("a", { class: "nav-item", href: "/admin" }, icon("shield"), h("span", null, "Admin panel "), h("span", { class: "admin-badge", style: "margin-left:auto" }, "Admin")));
    }
    sidebarFoot.appendChild(h("a", { class: "nav-item", href: "/settings" }, icon("settings"), h("span", { text: "Settings" })));
    sidebarFoot.appendChild(h("button", {
      class: "nav-item", type: "button",
      onclick: async () => {
        try { await signOut(); } catch (e) { toast.error(e.message); }
      }
    }, icon("logout"), h("span", { text: "Sign out" })));
  }

  function mobileNav() {
    const items = [
      { path: "/dashboard", label: "Home", icon: "home" },
      { path: "/batches", label: "Batches", icon: "layers" },
      { path: "/lectures", label: "Lectures", icon: "play-circle" },
      { path: "/tests", label: "Tests", icon: "clipboard" },
      { path: "/notifications", label: "Alerts", icon: "bell" }
    ];
    return h("nav", { class: "mobile-nav", "aria-label": "Mobile" },
      ...items.map(item => {
        const active = isActive(item.path);
        return h("a", { class: active ? "active" : "", href: item.path, "data-nav-path": item.path, "aria-current": active ? "page" : undefined },
          icon(item.icon, { size: 21 }),
          h("span", { text: item.label }),
          item.path === "/notifications" && unreadCount() ? h("i", { class: "nav-count", text: String(unreadCount()) }) : null
        );
      }),
      h("button", { type: "button", onclick: () => openSidebar(true) }, icon("menu", { size: 21 }), h("span", { text: "More" }))
    );
  }

  function openSidebar(open) {
    sidebar.classList.toggle("open", open);
    scrim.classList.toggle("hidden", !open);
    document.body.style.overflow = open ? "hidden" : "";
  }

  const topbar = h("header", { class: "topbar" },
    h("button", { class: "icon-btn menu-toggle", type: "button", "aria-label": "Open menu", onclick: () => openSidebar(true) }, icon("menu")),
    titleEl,
    actionsEl
  );

  const mobile = mobileNav();
  const el = h("div", { class: "app" }, sidebar, scrim, h("div", { class: "main-col" }, topbar, content), mobile);
  scrim.addEventListener("click", () => openSidebar(false));

  function renderTopbarActions() {
    const p = profile();
    const key = `${p?.name || ""}|${unreadCount()}`;
    if (key === actionsKey && actionsEl.childElementCount) return;
    actionsKey = key;
    clear(actionsEl);
    actionsEl.append(
      themeButton(),
      h("a", { class: "icon-btn", href: "/notifications", "aria-label": "Notifications" },
        icon("bell"),
        unreadCount() ? h("i", { class: "count-bubble", text: String(unreadCount()) }) : null
      ),
      h("a", { class: "row gap-8", href: "/profile", style: "padding:4px;border-radius:99px" }, avatar(p?.name || "S", { size: 34, ring: true }))
    );
  }

  function renderTopbar(meta = {}) {
    topTitle.textContent = meta.title || "Dashboard";
    topSubtitle.textContent = meta.subtitle || "";
    topSubtitle.classList.toggle("hidden", !meta.subtitle);
    renderTopbarActions();
  }

  function syncActive() {
    for (const link of el.querySelectorAll("[data-nav-path]")) {
      const path = link.getAttribute("data-nav-path");
      const active = isActive(path);
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }

  return {
    el,
    mount(node) { mount(content, node); },
    update({ route } = {}) {
      ensureSidebar();
      syncActive();
      renderTopbar({ title: route?.title || "Dashboard" });
    },
    setTitle(title, subtitle) { renderTopbar({ title, subtitle }); },
    setUnreadCounter(fn) { unreadCount = fn; sidebarKey = ""; actionsKey = ""; ensureSidebar(); renderTopbar({}); },
    refresh() { sidebarKey = ""; actionsKey = ""; ensureSidebar(); renderTopbar({}); }
  };
}

export function createAdminShell() {
  const sections = () => state.session?.adminSections || [];
  const nav = h("nav", { class: "side-nav", "aria-label": "Admin" });
  const content = h("main", { id: "main", class: "content" });
  const sidebar = h("aside", { class: "sidebar", id: "admin-sidebar" });
  const scrubEl = h("div", { class: "sidebar-scrim hidden" });
  const topTitle = h("span", { text: "Admin Overview" });
  const badgeText = h("span", { text: "Admin" });
  const titleEl = h("div", { class: "topbar-title" },
    h("h1", { class: "row gap-8", style: "align-items:center" }, topTitle, h("span", { class: "admin-badge" }, icon("shield", { size: 12 }), badgeText)),
    h("p", { text: "Manage content, students and platform settings." })
  );
  const actionsEl = h("div", { class: "topbar-actions" });

  let sidebarKey = "";
  let profileKey = "";

  function isActive(path) {
    return location.pathname === path;
  }

  function navHref(section) {
    return `/admin/${section.id}`;
  }

  function activeFor(section) {
    return location.pathname === navHref(section) || (section.id === "overview" && location.pathname === "/admin");
  }

  function renderNav() {
    clear(nav);
    nav.appendChild(h("div", { class: "nav-label", text: "Administration" }));
    if (!sections().length) {
      nav.appendChild(h("p", { class: "tiny muted", style: "padding:8px 12px;line-height:1.5" },
        "No admin sections are available for this account. Sign out and sign in again to refresh your permissions."));
      return;
    }
    for (const section of sections()) {
      const active = activeFor(section);
      nav.appendChild(h("a", {
        class: `nav-item ${active ? "active" : ""}`.trim(),
        href: navHref(section),
        "data-nav-path": navHref(section),
        "aria-current": active ? "page" : undefined
      }, icon(section.icon || ADMIN_ICONS[section.id] || "grid"), h("span", { text: section.label })));
    }
  }

  function renderSidebar() {
    const p = profile();
    clear(sidebar);
    sidebar.append(
      h("a", { class: "brand sidebar-brand", href: "/admin" },
        h("img", { class: "brand-logo-icon", src: "/favicon.svg?v=3", alt: "", width: "34", height: "34" }),
        h("span", null, "easy", h("span", { class: "brand-accent" }, "game"))
      ),
      h("a", { class: "side-profile", href: "/dashboard" },
        avatar(p?.name || "Admin", { size: 38 }),
        h("div", { class: "grow", style: "min-width:0" },
          h("b", { class: "truncate", text: p?.name || "Admin" }),
          h("small", { class: "truncate", text: state.session?.superAdmin ? "Super Admin" : "Administrator" })
        )
      ),
      nav,
      h("div", { class: "sidebar-foot" },
        h("a", { class: "nav-item", href: "/dashboard" }, icon("arrow-left"), h("span", { text: "Student view" })),
        h("button", {
          class: "nav-item", type: "button", onclick: async () => { try { await signOut(); } catch (e) { toast.error(e.message); } }
        }, icon("logout"), h("span", { text: "Sign out" }))
      )
    );
    renderNav();
  }

  function sectionsKey() {
    return sections().map(s => `${s.id}:${s.label}`).join(",");
  }

  /** The admin sidebar only depends on identity + granted sections, not on the current page. */
  function ensureSidebar() {
    const p = profile();
    const next = `${p?.name || ""}|${state.session?.superAdmin ? 1 : 0}|${sectionsKey()}`;
    if (next === sidebarKey && sidebar.childElementCount) return;
    sidebarKey = next;
    renderSidebar();
  }

  function syncActive() {
    for (const link of nav.querySelectorAll("[data-nav-path]")) {
      const path = link.getAttribute("data-nav-path");
      const active = isActive(path) || (path === "/admin/overview" && location.pathname === "/admin");
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }

  const topbar = h("header", { class: "topbar" },
    h("button", { class: "icon-btn menu-toggle", type: "button", "aria-label": "Open menu", onclick: () => { sidebar.classList.add("open"); scrubEl.classList.remove("hidden"); } }, icon("menu")),
    titleEl,
    actionsEl
  );
  scrubEl.addEventListener("click", () => { sidebar.classList.remove("open"); scrubEl.classList.add("hidden"); });

  const el = h("div", { class: "app" }, sidebar, scrubEl, h("div", { class: "main-col" }, topbar, content));

  function renderTopbar(title = "Admin Overview") {
    const isSuper = Boolean(state.session?.superAdmin);
    const nextProfileKey = `${profile()?.name || ""}|${isSuper ? 1 : 0}`;
    topTitle.textContent = title;
    badgeText.textContent = isSuper ? "Super Admin" : "Admin";
    if (nextProfileKey !== profileKey || !actionsEl.childElementCount) {
      profileKey = nextProfileKey;
      clear(actionsEl);
      actionsEl.append(
        h("a", { class: "btn btn-ghost btn-sm row gap-8", href: "/dashboard" }, icon("arrow-left", { size: 15 }), "Student view"),
        themeButton()
      );
    }
  }

  return {
    el,
    mount(node) { mount(content, node); },
    update({ route } = {}) {
      ensureSidebar();
      syncActive();
      renderTopbar(route?.title || "Admin Overview");
    },
    setTitle(title) { renderTopbar(title); }
  };
}

function themeButton() {
  const button = h("button", {
    class: "icon-btn", type: "button",
    "aria-label": "Switch colour theme",
    title: "Switch colour theme",
    onclick: () => {
      toggleTheme();
      button.replaceChildren(icon(currentTheme() === "dark" ? "moon" : "sun"));
    }
  }, icon(currentTheme() === "dark" ? "moon" : "sun"));
  return button;
}

export { firstName, session };
