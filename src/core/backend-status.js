/**
 * "Backend unavailable" recovery screen.
 *
 * Every admin action needs `/api/session` and the Sheets-backed API. When that
 * chain is broken the panel used to render pages full of dead buttons (or bounce
 * silently to /login), which is exactly the "nothing works, I keep having to
 * recreate the database" symptom. This screen names the failing dependency and
 * the exact fix instead of hiding it.
 */
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { api } from "./api.js";
import { toast } from "./toast.js";
import { state, loadSession } from "./store.js";

const CONFIG_HINTS = {
  SHEETS_NOT_CONFIGURED: {
    title: "Google Sheets is not connected",
    steps: [
      "Cloudflare Pages → your project → Settings → Variables and secrets.",
      "Add SHEET_JSON as an encrypted Secret containing the complete service-account JSON (one line).",
      "Add it for both Production and Preview, then redeploy."
    ]
  },
  SHEETS_API_ERROR: {
    title: "Google rejected the Sheets request",
    steps: [
      "Open the spreadsheet and share it with the service-account e-mail from SHEET_JSON as Editor.",
      "Enable the Google Sheets API in the Google Cloud project that owns that service account.",
      "If the key was rotated or revoked, replace SHEET_JSON and redeploy."
    ]
  },
  AUTH_REQUIRED: {
    title: "Your sign-in expired",
    steps: ["Sign out and sign in again — the app refreshes expired Firebase tokens automatically on the next request."]
  },
  NETWORK: {
    title: "The API could not be reached",
    steps: ["Check your internet connection.", "Confirm the site is deployed and /api/health answers.", "Reload this page."]
  }
};

export function backendProblemScreen(error, { onRetry } = {}) {
  const code = String(error?.code || "").toUpperCase();
  const message = String(error?.message || "The EasyGame API could not be reached.");
  const firebaseHint = {
    title: "Firebase sign-in verification failed",
    steps: [
      "Confirm the Firebase project and web API key in src/config.js match the project where the account exists.",
      "Firebase Console → Authentication → Sign-in method → Email/Password must be enabled.",
      "Add this site's domain under Authentication → Settings → Authorized domains."
    ]
  };
  const genericHint = {
    title: "The backend could not complete this request",
    steps: ["Reload the page.", "Open Diagnostics once the API responds to see which dependency is failing."]
  };
  const hint = CONFIG_HINTS[code]
    || (/SHEET_JSON/i.test(message) ? CONFIG_HINTS.SHEETS_NOT_CONFIGURED : null)
    || (/firebase/i.test(message) ? firebaseHint : genericHint);

  const detail = h("pre", { class: "code-block", style: "max-height:180px;overflow:auto" },
    [code ? `code: ${code}` : "", message].filter(Boolean).join("\n"));

  const retry = h("button", { class: "btn btn-primary", type: "button" }, icon("refresh"), "Retry connection");
  retry.addEventListener("click", async () => {
    retry.disabled = true;
    retry.textContent = "Checking…";
    try {
      await loadSession();
      toast.success("Connected. Loading the panel…");
      onRetry?.();
    } catch (next) {
      toast.error(next.message || "Still unavailable.", { title: "Still unavailable" });
      retry.disabled = false;
      retry.replaceChildren(icon("refresh"), document.createTextNode("Retry connection"));
    }
  });

  const reload = h("button", { class: "btn btn-soft", type: "button", onclick: () => location.reload() }, icon("refresh"), "Reload page");

  return h("div", { class: "content-narrow" },
    h("div", { class: "card stack gap-16", style: "margin-top:48px;padding:24px" },
      h("div", { class: "row gap-12" },
        h("span", { class: "stat-icon", style: "color:var(--rose)" }, icon("alert", { size: 20 })),
        h("div", { class: "grow" },
          h("h1", { style: "font-size:1.15rem;margin:0", text: hint.title }),
          h("p", { class: "muted small", style: "margin:4px 0 0", text: `${state.user?.email ? `Signed in as ${state.user.email}. ` : ""}Admin features stay disabled until the API answers.` })
        )
      ),
      detail,
      h("div", null,
        h("h4", { class: "mb-8", text: "How to fix it" }),
        h("ol", { class: "stack gap-8", style: "padding-left:20px;margin:0;font-size:.88rem;color:var(--text-soft)" },
          ...hint.steps.map(step => h("li", { text: step }))
        )
      ),
      h("div", { class: "row gap-8", style: "flex-wrap:wrap" }, retry, reload,
        h("a", { class: "btn btn-ghost", href: "/api/health", target: "_blank", rel: "noopener" }, icon("activity"), "Open /api/health")
      ),
      h("p", { class: "tiny faint", style: "margin:0", text: "This page is read-only and never creates, resets or overwrites your spreadsheet — the tabs, headers and rows you already have are kept." })
    )
  );
}

/** Compact banner variant used inside a page that loaded but has nothing to show. */
export function inlineProblem(error, { onRetry } = {}) {
  const code = String(error?.code || "").toUpperCase();
  const message = String(error?.message || "Could not reach the API.");
  const box = h("div", { class: "alert alert-danger", role: "alert" },
    icon("alert", { size: 18 }),
    h("div", { class: "grow" },
      h("b", { text: code === "SHEETS_NOT_CONFIGURED" ? "Google Sheets is not connected" : "Backend unavailable" }),
      h("div", { class: "small", text: message })
    )
  );
  if (onRetry) {
    const retry = h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: onRetry }, icon("refresh"), "Retry");
    box.appendChild(retry);
  }
  return box;
}

export { api };
