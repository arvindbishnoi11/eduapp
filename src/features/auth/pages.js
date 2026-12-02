/** Sign in, create account and password reset pages (Firebase Authentication). */
import { h } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { signIn, signUp, resetPassword, authErrorMessage } from "../../core/auth.js";
import { loadSession, patchSession } from "../../core/store.js";
import { navigate } from "../../core/router.js";
import { toast } from "../../core/toast.js";

function shell({ title, subtitle, children, footer }) {
  return h("div", { class: "auth-card" },
    h("div", { class: "card" },
      h("div", { class: "auth-head" },
        h("a", { class: "brand", href: "/" }, h("img", { class: "brand-logo-icon", src: "/favicon.svg?v=4", alt: "", width: "34", height: "34" }), h("span", null, "easy", h("span", { class: "brand-accent" }, "game"))),
        h("h1", { text: title }),
        h("p", { text: subtitle })
      ),
      children,
      footer
    )
  );
}

function messageBox() {
  return h("p", { class: "auth-message", role: "alert", "aria-live": "polite", style: "min-height:1.2em;margin:0;font-size:.85rem;color:var(--danger)" });
}

async function afterSignIn(next) {
  let session = null;
  try {
    session = await loadSession();
  } catch (error) {
    toast.error(error.message || "Signed in, but your profile could not be loaded.");
  }
  // Never force an already-complete student through onboarding again.
  const requested = next && next.startsWith("/") ? next : "";
  const target = session?.profile?.onboarded
    ? (requested && requested !== "/onboarding" ? requested : "/dashboard")
    : (requested || "/dashboard");
  navigate(target, { replace: true });
}

export function renderLogin({ query = {} } = {}) {
  const next = query.next || "";
  const email = h("input", { class: "input", type: "email", id: "login-email", placeholder: "you@example.com", autocomplete: "email", required: true });
  const password = h("input", { class: "input", type: "password", id: "login-password", placeholder: "Your password", autocomplete: "current-password", required: true });
  const message = messageBox();
  const submit = h("button", { class: "btn btn-primary btn-block", type: "submit" }, "Sign in", icon("arrow-right"));

  const form = h("form", { class: "auth-form", novalidate: false },
    field("Email address", "login-email", email),
    field("Password", "login-password", password, h("a", { class: "text-link tiny", href: "/reset" }, "Forgot password?")),
    message,
    submit
  );

  form.addEventListener("submit", async event => {
    event.preventDefault();
    message.textContent = "";
    submit.disabled = true;
    submit.textContent = "Signing in…";
    try {
      await signIn(email.value.trim(), password.value);
      await afterSignIn(next);
    } catch (error) {
      message.textContent = authErrorMessage(error);
      submit.disabled = false;
      submit.replaceChildren(document.createTextNode("Sign in "), icon("arrow-right"));
    }
  });

  return shell({
    title: "Welcome back",
    subtitle: "Sign in to continue your preparation.",
    children: form,
    footer: h("p", { class: "auth-alt" }, "New to EasyGame? ", h("a", { href: "/signup" }, "Create an account"))
  });
}

export function renderSignup({ query = {} } = {}) {
  const next = query.next || "";
  const name = h("input", { class: "input", type: "text", id: "signup-name", placeholder: "Your full name", autocomplete: "name", required: true, minlength: 2 });
  const email = h("input", { class: "input", type: "email", id: "signup-email", placeholder: "you@example.com", autocomplete: "email", required: true });
  const password = h("input", { class: "input", type: "password", id: "signup-password", placeholder: "At least 6 characters", autocomplete: "new-password", required: true, minlength: 6 });
  const message = messageBox();
  const submit = h("button", { class: "btn btn-primary btn-block", type: "submit" }, "Create account", icon("arrow-right"));

  const form = h("form", { class: "auth-form" },
    field("Full name", "signup-name", name),
    field("Email address", "signup-email", email),
    field("Password", "signup-password", password),
    message,
    submit,
    h("p", { class: "tiny faint", text: "Your display name is saved to your profile and used across EasyGame. Exam and class preferences are chosen in the next step." })
  );

  form.addEventListener("submit", async event => {
    event.preventDefault();
    message.textContent = "";
    if (name.value.trim().length < 2) { message.textContent = "Please enter your name (at least 2 characters)."; return; }
    submit.disabled = true;
    submit.textContent = "Creating your account…";
    try {
      const credential = await signUp(email.value.trim(), password.value);
      // Display name lives on the Firebase profile (as in the original app) and is
      // mirrored into the student record by /api/profile during onboarding.
      if (credential?.user && name.value.trim()) {
        try { await import("../../core/auth.js").then(m => m.setDisplayName(name.value.trim())); } catch { /* non-fatal */ }
      }
      await afterSignIn(next || "/onboarding");
    } catch (error) {
      message.textContent = authErrorMessage(error);
      submit.disabled = false;
      submit.replaceChildren(document.createTextNode("Create account "), icon("arrow-right"));
    }
  });

  return shell({
    title: "Create your account",
    subtitle: "Free to start. Built for JEE, NEET and Classes 11–12.",
    children: form,
    footer: h("p", { class: "auth-alt" }, "Already have an account? ", h("a", { href: "/login" }, "Sign in"))
  });
}

export function renderReset() {
  const email = h("input", { class: "input", type: "email", id: "reset-email", placeholder: "you@example.com", autocomplete: "email", required: true });
  const message = h("p", { class: "auth-message", role: "status", "aria-live": "polite", style: "min-height:1.2em;margin:0;font-size:.85rem" });
  const submit = h("button", { class: "btn btn-primary btn-block", type: "submit" }, "Email reset link", icon("send"));

  const form = h("form", { class: "auth-form" },
    field("Email address", "reset-email", email),
    message,
    submit,
    h("p", { class: "tiny faint", text: "Password reset is handled by Firebase Authentication. The email can take a minute to arrive — check spam too." })
  );

  form.addEventListener("submit", async event => {
    event.preventDefault();
    message.textContent = "";
    message.style.color = "var(--danger)";
    submit.disabled = true;
    submit.textContent = "Sending…";
    try {
      await resetPassword(email.value.trim());
      message.style.color = "var(--success)";
      message.textContent = "If an account exists for that email, a reset link is on its way.";
      toast.success("Password reset email sent.");
    } catch (error) {
      message.textContent = authErrorMessage(error);
    } finally {
      submit.disabled = false;
      submit.replaceChildren(document.createTextNode("Email reset link "), icon("send"));
    }
  });

  return shell({
    title: "Reset your password",
    subtitle: "We will email you a secure link.",
    children: form,
    footer: h("p", { class: "auth-alt" }, h("a", { href: "/login" }, "Back to sign in"))
  });
}

function field(label, forId, input, trailing = null) {
  const wrapper = h("div", { class: "field" },
    h("div", { class: "row between" },
      h("label", { for: forId, text: label }),
      trailing
    ),
    input
  );
  input.id = forId;
  return wrapper;
}

export { patchSession };
