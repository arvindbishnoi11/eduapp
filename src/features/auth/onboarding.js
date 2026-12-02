/**
 * Five-step onboarding wizard.
 * Saves the display name to the Firebase profile (as before) AND the exam/class
 * preferences to the backend, so the profile now syncs across devices instead of
 * living in one browser's localStorage.
 */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { auth, setDisplayName } from "../../core/auth.js";
import { profile as getProfile, patchProfile } from "../../core/store.js";
import { navigate } from "../../core/router.js";
import { toast } from "../../core/toast.js";
import { EXAMS, CLASS_LEVELS, LANGUAGES, GOAL_PRESETS } from "../../config.js";

const STEPS = ["Name", "Exam", "Level", "Preferences", "Done"];

export function renderOnboarding({ query = {} } = {}) {
  const existing = getProfile() || window.__easygameSession?.profile || {};
  // A newly created student row falls back to the email prefix as its name.
  // Treat that fallback as missing, but keep a real name entered at signup.
  const emailPrefix = String(existing.email || "").split("@")[0].trim().toLowerCase();
  const savedName = String(existing.name || "").trim();
  const firebaseName = String(auth.currentUser?.displayName || "").trim();
  const profileName = savedName && savedName.toLowerCase() !== emailPrefix ? savedName : firebaseName;
  const draft = {
    name: profileName,
    exam: query.exam || existing.exam || "",
    level: existing.level || "",
    targetYear: existing.targetYear || "",
    language: existing.language || "English",
    goals: existing.goals || "",
    dailyGoalMinutes: existing.dailyGoalMinutes || 60
  };
  // Signup already collects a name. Start at exam selection when that name exists,
  // so students are never asked for it twice.
  let step = draft.name ? 1 : 0;
  const busy = { value: false };

  const body = h("div", { class: "stack gap-16" });
  const error = h("p", { class: "field-error", role: "alert", "aria-live": "polite", style: "min-height:1.1em;margin:0" });
  const back = h("button", { class: "btn btn-ghost", type: "button" }, icon("arrow-left"), "Back");
  const next = h("button", { class: "btn btn-primary", type: "button" }, "Continue", icon("arrow-right"));
  const stepper = h("div", { class: "stepper", "aria-hidden": "true" }, ...STEPS.map(() => h("span")));
  // Keep a direct reference: render() runs before this detached card is mounted,
  // so document.getElementById() cannot find onboarding nodes yet.
  const stepLabel = h("span", { class: "tiny muted", id: "ob-step-label" });

  const card = h("div", { class: "onboarding-card card", style: "max-width:620px;margin:0 auto" },
    h("div", { class: "row between gap-12 mb-16" },
      h("a", { class: "brand", href: "/" }, h("img", { class: "brand-logo-icon", src: "/favicon.svg?v=3", alt: "", width: "34", height: "34" }), h("span", null, "easy", h("span", { class: "brand-accent" }, "game"))),
      stepLabel
    ),
    stepper,
    body,
    error,
    h("div", { class: "row between gap-12 mt-16" }, back, next)
  );

  back.addEventListener("click", () => { if (step > 0) { step--; render(); } });
  next.addEventListener("click", advance);

  function render() {
    clear(body);
    error.textContent = "";
    stepper.querySelectorAll("span").forEach((el, i) => {
      el.classList.toggle("done", i < step);
      el.classList.toggle("current", i === step);
    });
    stepLabel.textContent = `Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}`;
    back.classList.toggle("hidden", step === 0);
    next.classList.toggle("hidden", step === STEPS.length - 1);

    if (step === 0) body.append(
      h("span", { class: "eyebrow", text: "Let's set you up" }),
      h("h2", null, "What should we ", h("span", { class: "gradient-text" }, "call you?")),
      h("p", { class: "muted small", text: "Your display name appears on your dashboard, leaderboards and feedback replies." }),
      h("div", { class: "field mt-16" },
        h("label", { for: "ob-name", text: "Your full name" }),
        h("input", { class: "input", id: "ob-name", maxlength: "60", placeholder: "e.g. Ananya Sharma", value: draft.name, autocomplete: "name" })
      )
    );

    if (step === 1) {
      body.append(
        h("span", { class: "eyebrow", text: "Your goal" }),
        h("h2", null, "Which exam are you ", h("span", { class: "gradient-text" }, "targeting?")),
        h("p", { class: "muted small", text: "This decides which batches, lectures and tests you see first." }),
        choiceGrid("exam", EXAMS.map(exam => ({
          value: exam,
          title: exam,
          sub: exam === "JEE" ? "Engineering entrance" : "Medical entrance",
          symbol: exam === "JEE" ? "∑" : "＋"
        })))
      );
    }

    if (step === 2) {
      body.append(
        h("span", { class: "eyebrow", text: "Where you are" }),
        h("h2", null, "Which stage are you in?"),
        h("p", { class: "muted small", text: "You can change this later from your profile." }),
        choiceGrid("level", CLASS_LEVELS.map(level => ({
          value: level,
          title: level === "Class 11" ? "Class 11th" : level === "Class 12" ? "Class 12th" : "Dropper",
          sub: level === "Class 11" ? "Building foundations" : level === "Class 12" ? "Board + entrance prep" : "Focused repeat year"
        })))
      );
    }

    if (step === 3) {
      const year = new Date().getFullYear();
      body.append(
        h("span", { class: "eyebrow", text: "Personalisation (optional)" }),
        h("h2", null, "Make it yours"),
        h("p", { class: "muted small", text: "Everything here can be skipped or changed later." }),
        h("div", { class: "form-grid mt-16" },
          h("div", { class: "field" },
            h("label", { for: "ob-language", text: "Preferred language" }),
            select("ob-language", LANGUAGES, draft.language)
          ),
          h("div", { class: "field" },
            h("label", { for: "ob-year", text: "Target exam year" }),
            select("ob-year", ["", String(year + 1), String(year + 2), String(year + 3)], draft.targetYear, "Not sure yet")
          ),
          h("div", { class: "field span-2" },
            h("label", { text: "Study goals" }),
            h("div", { class: "pill-row" }, ...GOAL_PRESETS.map(goal => goalChip(goal)))
          ),
          h("div", { class: "field span-2" },
            h("label", { for: "ob-goal-text", text: "Anything specific you want to improve?" }),
            h("textarea", { class: "textarea", id: "ob-goal-text", maxlength: "500", placeholder: "e.g. Finish Physical Chemistry before the December test series" }, draft.goals)
          ),
          h("div", { class: "field span-2" },
            h("label", { for: "ob-daily", text: `Daily study target — ${draft.dailyGoalMinutes} minutes` }),
            h("input", { class: "input", id: "ob-daily", type: "range", min: "15", max: "480", step: "15", value: String(draft.dailyGoalMinutes) })
          )
        )
      );
      const daily = body.querySelector("#ob-daily");
      const dailyLabel = body.querySelector('label[for="ob-daily"]');
      daily.addEventListener("input", () => {
        draft.dailyGoalMinutes = Number(daily.value);
        dailyLabel.textContent = `Daily study target — ${daily.value} minutes`;
      });
    }

    if (step === 4) {
      next.classList.add("hidden");
      body.append(
        h("div", { class: "text-center", style: "padding:12px 0" },
          h("div", { style: "width:64px;height:64px;border-radius:20px;margin:0 auto 16px;display:grid;place-items:center;background:var(--gradient-brand);color:#fff;box-shadow:var(--glow-accent)" }, icon("check", { size: 30 })),
          h("h2", null, "You are all set, ", h("span", { class: "gradient-text" }, draft.name.split(" ")[0] || "there")),
          h("p", { class: "muted small mt-8", text: `${draft.exam} · ${draft.level}${draft.targetYear ? ` · Target ${draft.targetYear}` : ""}` }),
          h("div", { class: "row center gap-12 mt-24", style: "flex-wrap:wrap" },
            h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: finish }, "Open my dashboard", icon("arrow-right"))
          )
        )
      );
    }
  }

  function choiceGrid(key, options) {
    const grid = h("div", { class: "choice-grid mt-16" });
    for (const option of options) {
      const selected = draft[key] === option.value;
      grid.appendChild(h("button", {
        class: `choice-card ${selected ? "selected" : ""}`.trim(),
        type: "button",
        "aria-pressed": selected ? "true" : "false",
        onclick: () => {
          draft[key] = option.value;
          render();
        }
      },
      option.symbol ? h("span", { class: "choice-symbol", text: option.symbol }) : null,
      h("b", { text: option.title }),
      h("small", { text: option.sub || "" })
      ));
    }
    return grid;
  }

  function select(id, options, value, placeholder = "") {
    const el = h("select", { class: "select", id });
    if (placeholder) el.appendChild(h("option", { value: "", text: placeholder }));
    for (const option of options) {
      if (!option) continue;
      el.appendChild(h("option", { value: option, text: option, selected: option === value }));
    }
    el.addEventListener("change", () => {
      if (id === "ob-language") draft.language = el.value;
      if (id === "ob-year") draft.targetYear = el.value;
    });
    return el;
  }

  function goalChip(goal) {
    const selected = String(draft.goals || "").includes(goal);
    const chip = h("button", { class: `chip ${selected ? "active" : ""}`.trim(), type: "button", "aria-pressed": selected ? "true" : "false", text: goal });
    chip.addEventListener("click", () => {
      const current = String(draft.goals || "").split(",").map(s => s.trim()).filter(Boolean);
      const index = current.indexOf(goal);
      if (index >= 0) current.splice(index, 1); else current.push(goal);
      draft.goals = current.join(", ");
      chip.classList.toggle("active", index < 0);
      chip.setAttribute("aria-pressed", index < 0 ? "true" : "false");
      const area = body.querySelector("#ob-goal-text");
      if (area && !area.value.trim()) area.value = draft.goals;
    });
    return chip;
  }

  async function advance() {
    error.textContent = "";
    if (busy.value) return;

    if (step === 0) {
      const name = body.querySelector("#ob-name");
      draft.name = name.value.trim();
      if (draft.name.length < 2) { error.textContent = "Please enter your name (at least 2 characters)."; name.focus(); return; }
    }
    if (step === 1 && !draft.exam) { error.textContent = "Please choose JEE or NEET."; return; }
    if (step === 2 && !draft.level) { error.textContent = "Please choose your current class."; return; }
    if (step === 3) {
      const goalText = body.querySelector("#ob-goal-text");
      const combined = [goalText.value.trim(), draft.goals].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(" · ");
      draft.goals = combined.slice(0, 500);
    }
    busy.value = true;
    await save();
    busy.value = false;
    if (error.textContent) return;
    step++;
    render();
  }

  async function save() {
    next.disabled = true;
    next.textContent = "Saving…";
    try {
      if (draft.name) await setDisplayName(draft.name);
      const saved = await api.put("/api/profile", {
        ...(draft.name ? { name: draft.name } : {}),
        ...(draft.exam ? { exam: draft.exam } : {}),
        ...(draft.level ? { level: draft.level } : {}),
        targetYear: draft.targetYear || undefined,
        language: draft.language,
        goals: draft.goals,
        dailyGoalMinutes: draft.dailyGoalMinutes
      });
      if (saved?.profile) patchProfile(saved.profile);
      if (step === 3) toast.success("Profile saved. Your dashboard is personalised.", { title: "Welcome to EasyGame" });
    } catch (err) {
      error.textContent = err.message || "Could not save your profile.";
    } finally {
      next.disabled = false;
      clear(next);
      next.append(document.createTextNode("Continue "), icon("arrow-right"));
    }
  }

  async function finish() {
    if (busy.value) return;
    busy.value = true;
    const finishButton = body.querySelector("button");
    if (finishButton) { finishButton.disabled = true; finishButton.textContent = "Opening dashboard…"; }
    error.textContent = "";
    try {
      // Persist the required fields one final time. The previous step may have
      // completed its save while the session snapshot was still stale.
      const saved = await api.put("/api/profile", {
        ...(draft.name ? { name: draft.name } : {}),
        ...(draft.exam ? { exam: draft.exam } : {}),
        ...(draft.level ? { level: draft.level } : {}),
        targetYear: draft.targetYear || undefined,
        language: draft.language,
        goals: draft.goals,
        dailyGoalMinutes: draft.dailyGoalMinutes
      });
      if (saved?.profile) patchProfile(saved.profile);
      const profile = saved?.profile || getProfile();
      if (!profile?.onboarded) {
        const missing = [
          !profile?.name || profile.name.trim().length < 2 ? "name" : "",
          !profile?.exam ? "exam" : "",
          !profile?.level ? "class" : ""
        ].filter(Boolean);
        error.textContent = missing.length
          ? "We couldn't verify your " + missing.join(" and ") + " in your profile. Please go Back and select it again."
          : "Your profile was saved, but the server has not confirmed setup yet. Please retry once.";
        return;
      }
      // Refresh in background after applying the authoritative PUT response.
      loadSession().catch(err => console.warn("Session refresh after onboarding:", err));
      navigate("/dashboard", { replace: true });
    } catch (err) {
      error.textContent = err.message || "Could not save your profile. Please retry.";
    } finally {
      busy.value = false;
      if (finishButton) finishButton.disabled = false;
    }
  }

  render();
  return h("div", { class: "content", style: "max-width:760px" }, card);
}
