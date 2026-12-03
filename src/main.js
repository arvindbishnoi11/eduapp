/**
 * EasyGame application bootstrap.
 * Static ES modules — no build step, so the Cloudflare Pages "None" framework
 * preset keeps working exactly as before.
 */
import { observeAuth } from "./core/auth.js";
import { loadSession, clearSession, setUser, state } from "./core/store.js";
import { backendProblemScreen } from "./core/backend-status.js";
import { startRouter, registerRoutes, setAppRoot, setShellFactory, render, setRouteGuard } from "./core/router.js";
import { initTheme } from "./core/theme.js";
import { toast } from "./core/toast.js";
import { h } from "./core/dom.js";
import { createPublicShell, createAuthShell, createAppShell, createAdminShell, createBareShell } from "./ui/shell.js";
import { isAuthError } from "./core/api.js";

import { renderHome } from "./features/public/home.js";
import { renderLogin, renderSignup, renderReset } from "./features/auth/pages.js";
import { renderOnboarding } from "./features/auth/onboarding.js";
import { renderDashboard } from "./features/student/dashboard.js";
import { renderBatches, renderBatch, renderSeries, renderLectures, renderExplore } from "./features/student/library.js";
import { renderWatch } from "./features/student/watch.js";
import { renderTests, renderTestDetail, renderTestRun, renderResults, renderResultDetail } from "./features/student/assessment.js";
import { renderLeaderboard, renderAchievements } from "./features/student/gamification.js";
import { renderProfile, renderSettings, renderRedeem, renderNotifications, renderFeedback } from "./features/student/account.js";
import { renderAdminOverview } from "./features/admin/overview.js";
import { renderAdminStudents } from "./features/admin/students.js";
import { renderAdminContent } from "./features/admin/contentManager.js";
import { renderAdminYoutube } from "./features/admin/youtube.js";
import { renderAdminTests, renderAdminQuestions, renderAdminResults } from "./features/admin/assessment.js";
import { renderAdminFeedback } from "./features/admin/feedback.js";
import { renderAdminAdmins, renderAdminAudit, renderAdminSettings, renderAdminDiagnostics } from "./features/admin/governance.js";

initTheme();

const routes = [
  { path: "/", layout: "public", title: "Home", render: () => renderHome() },
  { path: "/login", layout: "auth", title: "Sign in", render: ctx => renderLogin(ctx) },
  { path: "/signup", layout: "auth", title: "Create account", render: ctx => renderSignup(ctx) },
  { path: "/reset", layout: "auth", title: "Reset password", render: () => renderReset() },
  { path: "/onboarding", layout: "bare", title: "Set up your profile", render: () => renderOnboarding() },

  { path: "/dashboard", layout: "app", title: "Dashboard", render: () => renderDashboard() },
  { path: "/explore", layout: "app", title: "Explore", render: ctx => renderExplore(ctx) },
  { path: "/batches", layout: "app", title: "My Batches", render: ctx => renderBatches(ctx) },
  { path: "/batches/:id", layout: "app", title: "Batch", render: ctx => renderBatch(ctx) },
  { path: "/series/:id", layout: "app", title: "Lecture series", render: ctx => renderSeries(ctx) },
  { path: "/lectures", layout: "app", title: "Lectures", render: ctx => renderLectures(ctx) },
  { path: "/lecture/:id", layout: "app", title: "Lecture", render: ctx => renderWatch(ctx) },
  { path: "/tests", layout: "app", title: "Tests", render: ctx => renderTests(ctx) },
  { path: "/tests/:id", layout: "app", title: "Test", render: ctx => renderTestDetail(ctx) },
  { path: "/tests/:id/run", layout: "app", title: "Test in progress", render: ctx => renderTestRun(ctx) },
  { path: "/results", layout: "app", title: "Results", render: ctx => renderResults(ctx) },
  { path: "/results/:id", layout: "app", title: "Result", render: ctx => renderResultDetail(ctx) },
  { path: "/leaderboard", layout: "app", title: "Leaderboard", render: ctx => renderLeaderboard(ctx) },
  { path: "/achievements", layout: "app", title: "Achievements", render: () => renderAchievements() },
  { path: "/notifications", layout: "app", title: "Notifications", render: ctx => renderNotifications(ctx) },
  { path: "/profile", layout: "app", title: "My Profile", render: () => renderProfile() },
  { path: "/feedback", layout: "app", title: "Feedback", render: ctx => renderFeedback(ctx) },
  { path: "/settings", layout: "app", title: "Settings", render: () => renderSettings() },
  { path: "/redeem", layout: "app", title: "Redeem code", render: () => renderRedeem() },

  { path: "/admin", layout: "admin", title: "Admin Overview", render: ctx => renderAdminOverview(ctx) },
  { path: "/admin/students", layout: "admin", title: "Students", render: ctx => renderAdminStudents(ctx) },
  { path: "/admin/:section", layout: "admin", title: "Admin", render: ctx => adminSection(ctx) }
];

const ADMIN_SECTIONS = {
  overview: ctx => renderAdminOverview(ctx),
  students: ctx => renderAdminStudents(ctx),
  batches: ctx => renderAdminContent(ctx, "batches"),
  series: ctx => renderAdminContent(ctx, "series"),
  lectures: ctx => renderAdminContent(ctx, "lectures"),
  youtube: ctx => renderAdminYoutube(ctx),
  tests: ctx => renderAdminTests(ctx),
  questions: ctx => renderAdminQuestions(ctx),
  results: ctx => renderAdminResults(ctx),
  banners: ctx => renderAdminContent(ctx, "banners"),
  notifications: ctx => renderAdminContent(ctx, "notifications"),
  feedback: ctx => renderAdminFeedback(ctx),
  codes: ctx => renderAdminContent(ctx, "codes"),
  analytics: ctx => renderAdminOverview({ ...ctx, analyticsOnly: true }),
  admins: ctx => renderAdminAdmins(ctx),
  permissions: ctx => renderAdminSettings({ ...ctx, query: { ...(ctx.query || {}), tab: "presets" } }),
  audit: ctx => renderAdminAudit(ctx),
  settings: ctx => renderAdminSettings(ctx),
  diagnostics: ctx => renderAdminDiagnostics(ctx)
};

function adminSection(ctx) {
  const id = ctx.params.section;
  const renderer = ADMIN_SECTIONS[id];
  if (!renderer) {
    return h("div", { class: "content-narrow" },
      h("div", { class: "empty", style: "margin-top:60px" },
        h("div", { class: "empty-icon" }, "?"),
        h("b", { text: "Unknown admin section" }),
        h("p", { text: `There is no admin page called "${id}".` }),
        h("a", { class: "btn btn-primary", href: "/admin" }, "Back to overview")
      )
    );
  }
  const allowed = state.session?.superAdmin || (state.session?.adminSections || []).some(s => s.id === id);
  if (!allowed) {
    return h("div", { class: "content-narrow" },
      h("div", { class: "empty empty-error", style: "margin-top:60px" },
        h("div", { class: "empty-icon" }, "!"),
        h("b", { text: "You do not have access to this section" }),
        h("p", { text: "Ask the Super Admin to grant you the related permission." }),
        h("a", { class: "btn btn-soft", href: "/admin" }, "Back to overview")
      )
    );
  }
  return renderer(ctx);
}

registerRoutes(routes);
setAppRoot(document.getElementById("app"));
setShellFactory("public", createPublicShell);
setShellFactory("auth", createAuthShell);
setShellFactory("app", createAppShell);
setShellFactory("admin", createAdminShell);
setShellFactory("bare", createBareShell);

/** Route guards — navigation only. The server re-checks every permission. */
function guard(route) {
  const signedIn = Boolean(state.user);
  const needsAuth = ["app", "admin", "bare"].includes(route.layout);

  if (needsAuth && !signedIn) {
    const next = encodeURIComponent(location.pathname + location.search);
    return `/login?next=${next}`;
  }
  // Signed in, but the server session could not be resolved (Sheets secret
  // missing, service account revoked, Sheets API disabled…). Keep the user on
  // the page they asked for and explain the real cause: bouncing to /login made
  // the admin panel look dead and hid the misconfiguration.
  if (needsAuth && signedIn && !state.session && state.error) {
    return { node: backendProblemScreen(state.error) };
  }
  if (needsAuth && signedIn && !state.session && !state.loading) {
    return { node: backendProblemScreen({ code: "NETWORK", message: "The session could not be loaded. Retry once the API is reachable." }) };
  }
  if (signedIn && route.layout === "auth") return "/dashboard";
  if (signedIn && route.path === "/") return "/dashboard";
  const studentProfile = state.session?.profile;
  // Redirect only when the server has positively returned an incomplete
  // profile. A missing/stale session object must not bounce users into the
  // wizard from every page; let the page show a recoverable API error instead.
  if (route.layout === "app" && signedIn && studentProfile && studentProfile.onboarded === false) return "/onboarding";
  if (route.path === "/onboarding" && signedIn && studentProfile?.onboarded === true) return "/dashboard";
  if (route.layout === "admin" && signedIn && !state.session?.isAdmin) {
    toast.error("Administrator access required.");
    return "/dashboard";
  }
  // An admin without "View platform analytics" has no Overview page: send them
  // to the first section they can actually open instead of a permission error.
  if (route.path === "/admin" && signedIn && state.session?.isAdmin && !state.session?.superAdmin) {
    const sections = state.session?.adminSections || [];
    if (sections.length && !sections.some(section => section.id === "overview")) return `/admin/${sections[0].id}`;
  }
  return null;
}

setRouteGuard(route => guard(route));

async function boot() {
  const root = document.getElementById("app");
  try {
    await new Promise(resolve => {
      let settled = false;
      observeAuth(async user => {
        if (settled) { await onAuthChange(user); return; }
        settled = true;
        await onAuthChange(user, { initial: true });
        resolve();
      });
      // Safety net: never leave the boot screen if the SDK cannot reach Firebase.
      setTimeout(() => { if (!settled) { settled = true; resolve(); } }, 9000);
    });
  } catch (error) {
    console.error("Boot failed", error);
    root?.replaceChildren(h("div", { class: "alert alert-danger", style: "margin:40px auto;max-width:620px" },
      h("div", null, h("b", { text: "EasyGame could not start" }),
        h("div", { text: error.message || "Unknown error." }))));
  }
  startRouter();
}

async function onAuthChange(user, { initial = false } = {}) {
  // Record identity before talking to the API: a failed session load must not
  // make the router believe nobody is signed in.
  setUser(user);
  if (user) {
    try {
      await loadSession();
    } catch (error) {
      if (!isAuthError(error)) {
        const sheetsMissing = error.code === "SHEETS_NOT_CONFIGURED" || /SHEET_JSON/i.test(String(error.message || ""));
        toast.error(
          sheetsMissing
            ? "Google Sheets is not connected. An administrator must add SHEET_JSON in Cloudflare Pages → Settings → Variables and Secrets (Production and Preview), then redeploy. Nothing in your spreadsheet is lost."
            : (error.message || "Could not reach the EasyGame API."),
          { title: sheetsMissing ? "Google Sheets setup required" : "Backend unavailable", duration: 16000 }
        );
      } else {
        toast.error(error.message || "Your sign-in expired. Please sign in again.", { title: "Session expired" });
      }
    }
  } else {
    clearSession();
  }
  if (!initial) await render();
}

boot();
