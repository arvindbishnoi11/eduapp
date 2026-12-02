/** Profile, settings, access-code redemption, notifications and feedback. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { toast } from "../../core/toast.js";
import { state, profile, stats, levelInfo, loadSession } from "../../core/store.js";
import { navigate } from "../../core/router.js";
import {
  pageHead, emptyState, card, badge, avatar, field, alertBox, dataTable, tabs
} from "../../core/format-extra.js";
import { fmtDateTime, fmtRelative, fmtMinutes, fmtNumber, fmtDate } from "../../core/format.js";
import { EXAMS, CLASS_LEVELS, LANGUAGES, FEEDBACK_CATEGORIES } from "../../config.js";
import { setDisplayName } from "../../core/auth.js";

/* ------------------------------------------------------------------ profile */
export async function renderProfile() {
  const p = profile();
  const s = stats();
  const lvl = levelInfo();
  const wrap = h("div", { class: "stack gap-16" });

  wrap.appendChild(h("section", { class: "hero-welcome" },
    avatar(p?.name || "Student", { size: 76, ring: true }),
    h("div", { class: "grow", style: "min-width:220px" },
      h("h2", { text: p?.name || "Student" }),
      h("p", { class: "muted small", text: p?.email || "" }),
      h("div", { class: "pill-row mt-12" },
        p?.exam ? badge(p.exam, "badge-violet") : badge("Exam not set", "badge-amber"),
        p?.level ? badge(p.level, "badge-cyan") : badge("Class not set", "badge-amber"),
        p?.targetYear ? badge(`Target ${p.targetYear}`, "badge-mint") : null,
        p?.language ? badge(p.language, "") : null
      )
    ),
    h("div", { class: "xp-orb", style: `--p:${Math.round((lvl?.progress || 0) * 100)}` },
      h("div", null, h("b", { text: String(lvl?.level || 1) }), h("small", { text: "LEVEL" }))
    )
  ));

  wrap.appendChild(h("div", { class: "stat-grid" },
    statTile("Total XP", fmtNumber(s?.totalXp || 0)),
    statTile("Study time", fmtMinutes(s?.studyMinutes || 0)),
    statTile("Lectures done", String(s?.completedLectures || 0)),
    statTile("Tests attempted", String(s?.testsAttempted || 0)),
    statTile("Best score", s?.bestScore ? `${s.bestScore}%` : "—"),
    statTile("Streak", `${s?.streak || 0}d`)
  ));

  const form = h("form", { class: "card stack gap-16" });
  const nameInput = h("input", { class: "input", value: p?.name || "", maxlength: "60", required: true, id: "pf-name" });
  const examSelect = h("select", { class: "select", id: "pf-exam" },
    h("option", { value: "", text: "Choose your exam" }),
    ...EXAMS.map(exam => h("option", { value: exam, text: exam, selected: p?.exam === exam }))
  );
  const levelSelect = h("select", { class: "select", id: "pf-level" },
    h("option", { value: "", text: "Choose your class" }),
    ...CLASS_LEVELS.map(level => h("option", { value: level, text: level, selected: p?.level === level }))
  );
  const yearInput = h("input", { class: "input", value: p?.targetYear || "", inputmode: "numeric", placeholder: "2027", id: "pf-year" });
  const languageSelect = h("select", { class: "select", id: "pf-language" },
    ...LANGUAGES.map(language => h("option", { value: language, text: language, selected: p?.language === language }))
  );
  const goalInput = h("input", { class: "input", type: "number", min: "15", max: "960", step: "15", value: String(p?.dailyGoalMinutes || 60), id: "pf-goal" });
  const goalsArea = h("textarea", { class: "textarea", maxlength: "500", placeholder: "What do you want to improve?", id: "pf-goals" }, p?.goals || "");
  const saveButton = h("button", { class: "btn btn-primary", type: "submit" }, "Save profile", icon("check"));

  form.append(
    h("div", null, h("h3", { text: "Edit profile" }), h("p", { class: "muted small", text: "Changes sync to every device you sign in on." })),
    h("div", { class: "form-grid" },
      field({ label: "Display name", input: nameInput, id: "pf-name", hint: "Shown on leaderboards and feedback replies." }),
      field({ label: "Preferred language", input: languageSelect, id: "pf-language" }),
      field({ label: "Target exam", input: examSelect, id: "pf-exam" }),
      field({ label: "Academic level", input: levelSelect, id: "pf-level" }),
      field({ label: "Target exam year", input: yearInput, id: "pf-year" }),
      field({ label: "Daily study target (minutes)", input: goalInput, id: "pf-goal" }),
      field({ label: "Study goals", input: goalsArea, id: "pf-goals", hint: "Optional — free text." })
    ),
    h("div", { class: "row gap-8", style: "justify-content:flex-end" }, saveButton)
  );

  form.addEventListener("submit", async event => {
    event.preventDefault();
    saveButton.disabled = true;
    saveButton.textContent = "Saving…";
    try {
      const name = nameInput.value.trim();
      if (name.length < 2) throw new Error("Please enter a name with at least 2 characters.");
      if (name !== p?.name) await setDisplayName(name);
      const result = await api.put("/api/profile", {
        name, exam: examSelect.value, level: levelSelect.value, language: languageSelect.value,
        targetYear: yearInput.value.trim() || undefined, dailyGoalMinutes: Number(goalInput.value) || 60,
        goals: goalsArea.value.trim()
      });
      await loadSession();
      toast.success(result.saved ? "Profile saved." : "Profile saved.");
      navigate("/profile");
    } catch (error) {
      toast.error(error.message);
    } finally {
      saveButton.disabled = false;
      saveButton.replaceChildren(document.createTextNode("Save profile "), icon("check"));
    }
  });

  wrap.appendChild(form);

  // Bookmarks + enrolled batches
  const [bookmarksRes, batchesRes, attemptsRes] = await Promise.allSettled([
    api.get("/api/content/bookmarks"),
    api.get("/api/content/batches"),
    api.get("/api/content/attempts")
  ]);

  wrap.appendChild(h("div", { class: "split-2" },
    card("", h("h3", { class: "mb-12", text: "Enrolled batches" }),
      batchesRes.status === "fulfilled" && (batchesRes.value.items || []).length
        ? h("div", { class: "stack gap-8" }, ...batchesRes.value.items.map(b =>
          h("a", { class: "notification-item", href: `/batches/${b.id}` },
            h("span", { class: "n-icon" }, icon("layers")),
            h("div", { class: "grow" }, h("b", { text: b.name }), h("p", { text: b.teacher || "Faculty" })),
            badge(b.enrolled ? "Enrolled" : "Open", b.enrolled ? "badge-cyan" : "badge-mint")
          )))
        : emptyState({ title: "No batches yet", message: "Join a batch or redeem an access code.", iconName: "layers", action: h("a", { class: "btn btn-soft btn-sm", href: "/redeem" }, "Redeem code") })
    ),
    card("", h("h3", { class: "mb-12", text: "Saved lectures" }),
      bookmarksRes.status === "fulfilled" && (bookmarksRes.value.items || []).length
        ? h("div", { class: "stack gap-8" }, ...bookmarksRes.value.items.slice(0, 8).map(b =>
          h("a", { class: "notification-item", href: `/lecture/${b.lectureId}` },
            h("span", { class: "n-icon" }, icon("bookmark")),
            h("div", { class: "grow" }, h("b", { text: "Bookmarked lecture" }), h("small", { class: "muted", text: fmtRelative(b.createdAt) })),
            icon("chevron-right")
          )))
        : emptyState({ title: "No bookmarks yet", message: "Tap Bookmark on any lecture to save it here.", iconName: "bookmark" })
    )
  ));

  const attempts = attemptsRes.status === "fulfilled" ? (attemptsRes.value.items || []).filter(a => a.submittedAt) : [];
  wrap.appendChild(card("",
    h("div", { class: "panel-title" }, h("div", null, h("h3", { text: "Test history" }), h("p", { text: `${attempts.length} submitted attempts` })), h("a", { class: "text-link", href: "/results" }, "All results", icon("arrow-right"))),
    attempts.length
      ? dataTable({
        columns: [
          { label: "Test", render: row => row.testTitle || "Test" },
          { label: "Submitted", render: row => fmtDateTime(row.submittedAt) },
          { label: "Score", render: row => `${row.score}/${row.maxMarks}`, numeric: true },
          { label: "Accuracy", render: row => `${row.accuracy}%`, numeric: true },
          { label: "Rank", render: row => row.rank ? `#${row.rank}` : "—" }
        ],
        rows: attempts.slice(0, 10)
      })
      : emptyState({ title: "No tests submitted yet", message: "Your performance graph fills in as you attempt tests.", iconName: "clipboard" })
  ));

  return wrap;
}

function statTile(label, value) {
  return h("div", { class: "card stat-card" }, h("small", { text: label }), h("strong", { text: String(value) }));
}

/* ----------------------------------------------------------------- settings */
export function renderSettings() {
  const p = profile();
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({ eyebrow: "Preferences", title: "Settings", subtitle: "Theme, notifications and account controls." }));

  const themeToggle = h("div", { class: "row between gap-12" },
    h("div", null, h("b", { text: "Appearance" }), h("p", { class: "muted small", text: "Dark is the default; light theme is available for daytime reading." })),
    h("div", { class: "row gap-8" },
      h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => setThemeAndRefresh("dark") }, icon("moon"), "Dark"),
      h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => setThemeAndRefresh("light") }, icon("sun"), "Light")
    )
  );

  const soundToggle = h("label", { class: "checkbox-row" },
    h("input", { type: "checkbox", checked: localStorage.getItem("easygame-levelup-sound") !== "off", onchange: event => {
      localStorage.setItem("easygame-levelup-sound", event.target.checked ? "on" : "off");
      toast.success(event.target.checked ? "Level-up sound on." : "Level-up sound off.");
    } }),
    "Play a sound when I level up"
  );

  wrap.appendChild(card("", themeToggle, h("hr", { class: "divider" }), soundToggle));
  wrap.appendChild(card("",
    h("h3", { class: "mb-8", text: "Account" }),
    h("p", { class: "muted small", text: `Signed in as ${p?.email || state.user?.email || ""}. Display name and exam preferences are editable from your profile.` }),
    h("div", { class: "row gap-8 mt-16", style: "flex-wrap:wrap" },
      h("a", { class: "btn btn-soft", href: "/profile" }, icon("user"), "Edit profile"),
      h("a", { class: "btn btn-ghost", href: "/feedback" }, icon("message"), "Send feedback"),
      h("a", { class: "btn btn-ghost", href: "/reset" }, icon("lock"), "Change password")
    )
  ));
  wrap.appendChild(card("card-flat",
    h("h3", { class: "mb-8", text: "About your data" }),
    h("p", { class: "small muted", text: "Your watch progress, XP, notes and bookmarks are stored against your account so they follow you across devices. XP is calculated on the server from verified playback — refreshing a page never duplicates it. You can ask the platform owner to delete your account data at any time." })
  ));
  return wrap;
}

function setThemeAndRefresh(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  try { localStorage.setItem("easygame-theme", theme); } catch { /* ignore */ }
  toast.success(`${theme === "dark" ? "Dark" : "Light"} theme enabled.`);
}

/* ------------------------------------------------------------------- redeem */
export function renderRedeem() {
  const wrap = h("div", { class: "content-narrow stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Unlock content",
    title: "Redeem an access code",
    subtitle: "Enter the code your teacher gave you to unlock a secret batch, a special test or a limited-time campaign."
  }));

  const input = h("input", { class: "input code-box", placeholder: "XXXXXXXX", maxlength: "24", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", "aria-label": "Access code" });
  const message = h("p", { class: "field-error", role: "alert", style: "min-height:1.1em;margin:0" });
  const button = h("button", { class: "btn btn-primary btn-block", type: "button" }, "Redeem code", icon("key"));

  const form = h("form", { class: "card stack gap-12", onsubmit: event => event.preventDefault() },
    h("label", { class: "field-label", for: "redeem-code", text: "Access code" }),
    input,
    message,
    button,
    h("p", { class: "tiny faint", text: "Codes are validated on the server. Expired, revoked, exhausted or personally issued codes are rejected." })
  );

  button.addEventListener("click", async () => {
    message.textContent = "";
    const code = input.value.trim();
    if (code.length < 4) { message.textContent = "Enter the full code."; return; }
    button.disabled = true;
    button.textContent = "Checking…";
    try {
      const result = await api.post("/api/codes/redeem", { code });
      toast.success(`Unlocked: ${result.unlocked?.name || "content"}`, { title: "Code redeemed" });
      await loadSession();
      if (result.unlocked?.path) navigate(result.unlocked.path);
      else navigate("/batches");
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
      button.replaceChildren(document.createTextNode("Redeem code "), icon("key"));
    }
  });

  wrap.appendChild(form);
  return wrap;
}

/* ----------------------------------------------------------- notifications */
export async function renderNotifications() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Stay updated",
    title: "Notifications",
    subtitle: "Announcements, test reminders and batch updates sent to you.",
    actions: h("button", { class: "btn btn-soft", type: "button", onclick: markAll }, icon("check"), "Mark all read")
  }));

  const body = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Loading notifications…"));
  wrap.appendChild(body);

  let items = [];
  async function load() {
    clear(body);
    try {
      const data = await api.get("/api/content/notifications");
      items = data.items || [];
      if (!items.length) {
        body.appendChild(emptyState({ title: "No notifications yet", message: "When your institute sends an announcement, it lands here.", iconName: "bell" }));
        return;
      }
      for (const note of items) body.appendChild(noteRow(note));
    } catch (error) {
      body.appendChild(emptyState({ title: "Could not load notifications", message: error.message, error: true, iconName: "alert" }));
    }
  }

  function noteRow(note) {
    const row = h("div", { class: `notification-item ${note.read ? "" : "unread"}` },
      h("span", { class: "n-icon" }, icon(note.priority === "urgent" ? "alert" : "bell")),
      h("div", { class: "grow" },
        h("b", { text: note.title }),
        note.message ? h("p", { class: "clamp-2", text: note.message }) : null,
        h("time", { text: fmtRelative(note.createdAt) }),
        note.link ? h("a", { class: "text-link tiny mt-8", href: note.link }, "Open", icon("arrow-right")) : null
      ),
      h("button", {
        class: "icon-btn", type: "button", "aria-label": note.read ? "Mark as unread" : "Mark as read",
        onclick: async () => {
          try {
            await api.post("/api/notifications/read", note.read ? { id: note.id, unread: true } : { ids: [note.id] });
            note.read = !note.read;
            row.classList.toggle("unread", !note.read);
          } catch (error) { toast.error(error.message); }
        }
      }, icon(note.read ? "eye-off" : "check"))
    );
    if (note.link) {
      row.addEventListener("click", async event => {
        if (event.target.closest("button")) return;
        try { if (!note.read) await api.post("/api/notifications/read", { ids: [note.id] }); } catch { /* ignore */ }
        navigate(note.link);
      });
    }
    return row;
  }

  async function markAll() {
    try {
      const result = await api.post("/api/notifications/read", { all: true });
      toast.success(result.marked ? `${result.marked} notification(s) marked read.` : "Everything is already read.");
      await load();
    } catch (error) { toast.error(error.message); }
  }

  await load();
  return wrap;
}

/* ----------------------------------------------------------------- feedback */
export async function renderFeedback({ query = {} }) {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "We are listening",
    title: "Feedback and support",
    subtitle: "Report a problem, suggest a feature or tell us what is working. Every report is tracked and answered by the team."
  }));

  const form = card("", h("h3", { class: "mb-12", text: "Send feedback" }));
  const categorySelect = h("select", { class: "select", id: "fb-category" },
    ...FEEDBACK_CATEGORIES.map(category => h("option", { value: category, text: category, selected: category === query.category }))
  );
  const subjectInput = h("input", { class: "input", id: "fb-subject", maxlength: "140", placeholder: "Short summary", required: true });
  const descriptionArea = h("textarea", { class: "textarea", id: "fb-description", maxlength: "4000", placeholder: "Describe the issue or your suggestion…", required: true });
  const relatedInput = h("input", { class: "input", id: "fb-related", maxlength: "64", placeholder: "Optional lecture/test id", value: query.lectureId || "" });
  const submitButton = h("button", { class: "btn btn-primary", type: "submit" }, "Send feedback", icon("send"));

  const formEl = h("form", { class: "stack gap-12" },
    h("div", { class: "form-grid" },
      field({ label: "Category", input: categorySelect, id: "fb-category" }),
      field({ label: "Related content", input: relatedInput, id: "fb-related", hint: "Optional — the lecture or test this is about." })
    ),
    field({ label: "Subject", input: subjectInput, id: "fb-subject" }),
    field({ label: "Description", input: descriptionArea, id: "fb-description" }),
    h("div", { class: "row", style: "justify-content:flex-end" }, submitButton)
  );
  form.appendChild(formEl);

  formEl.addEventListener("submit", async event => {
    event.preventDefault();
    submitButton.disabled = true;
    submitButton.textContent = "Sending…";
    try {
      await api.post("/api/content/feedback", {
        category: categorySelect.value,
        subject: subjectInput.value.trim(),
        description: descriptionArea.value.trim(),
        relatedType: relatedInput.value.trim() ? "lecture" : "",
        relatedId: relatedInput.value.trim()
      });
      toast.success("Thanks — your feedback was recorded.", { title: "Feedback sent" });
      subjectInput.value = "";
      descriptionArea.value = "";
      relatedInput.value = "";
      await loadMine();
    } catch (error) {
      toast.error(error.message);
    } finally {
      submitButton.disabled = false;
      submitButton.replaceChildren(document.createTextNode("Send feedback "), icon("send"));
    }
  });

  wrap.appendChild(form);

  const mineTitle = h("h3", { class: "mb-12", text: "Your submissions" });
  const mineBody = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Loading…"));
  wrap.appendChild(card("", mineTitle, mineBody));

  async function loadMine() {
    clear(mineBody);
    try {
      const data = await api.get("/api/content/feedback");
      const items = data.items || [];
      if (!items.length) {
        mineBody.appendChild(emptyState({ title: "No feedback submitted yet", message: "Anything you send appears here with its current status.", iconName: "message" }));
        return;
      }
      for (const item of items) {
        mineBody.appendChild(h("div", { class: "review-item" },
          h("div", { class: "row between gap-12 mb-8", style: "flex-wrap:wrap" },
            h("b", { text: item.subject }),
            badge(item.status || "New", statusTone(item.status))
          ),
          h("p", { class: "small muted", text: `${item.category} · ${fmtDate(item.createdAt)}` }),
          h("p", { class: "small mt-8", style: "white-space:pre-line", text: item.description }),
          item.reply ? h("div", { class: "alert alert-success mt-12" }, icon("message"), h("div", null, h("b", { text: "Reply from the team" }), h("div", { style: "white-space:pre-line", text: item.reply }))) : null
        ));
      }
    } catch (error) {
      mineBody.appendChild(emptyState({ title: "Could not load your feedback", message: error.message, error: true, iconName: "alert" }));
    }
  }

  await loadMine();
  return wrap;
}

function statusTone(status) {
  const value = String(status || "").toLowerCase();
  if (["resolved", "sent"].includes(value)) return "badge-mint";
  if (["in progress", "under review"].includes(value)) return "badge-amber";
  if (["rejected"].includes(value)) return "badge-rose";
  return "badge-blue";
}

export { fmtNumber, tabs, alertBox };
