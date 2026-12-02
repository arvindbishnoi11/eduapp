/** Admin: student directory with search, filters, progress and results (matches /api/admin/students). */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { toast } from "../../core/toast.js";
import { can } from "../../core/store.js";
import { pageHead, badge, avatar, card, alertBox } from "../../core/format-extra.js";
import { adminTablePage, actionButton, openFormDrawer } from "./shared.js";
import { openDrawer, confirmDialog } from "../../core/modal.js";
import { fmtDateTime, fmtDate, fmtNumber, fmtMinutes } from "../../core/format.js";

export async function renderAdminStudents() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Administration",
    title: "Students",
    subtitle: "Search the student directory, review progress and results, or edit a profile when a student asks for a correction."
  }));

  let rows = [];
  const page = adminTablePage({
    title: "",
    subtitle: "",
    searchPlaceholder: "Search by name, email or UID…",
    filters: [
      { key: "exam", label: "All exams", options: ["JEE", "NEET"] },
      { key: "status", label: "All statuses", options: [{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }] }
    ],
    columns: [
      { label: "Student", render: row => h("div", { class: "row gap-12" }, avatar(row.name, { size: 32, soft: true }), h("div", { style: "min-width:0" }, h("b", { class: "truncate", style: "display:block", text: row.name }), h("div", { class: "tiny muted truncate", text: row.email || "—" }))) },
      { label: "Exam", render: row => row.exam ? badge(row.exam, "badge-violet") : h("span", { class: "tiny faint", text: "not set" }) },
      { label: "Level", render: row => `L${row.level || 1}`, numeric: true },
      { label: "XP", render: row => fmtNumber(row.xp || 0), numeric: true },
      { label: "Streak", render: row => `${row.streak || 0}d`, numeric: true },
      { label: "Joined", render: row => row.createdAt ? fmtDate(row.createdAt) : "—" },
      { label: "Last active", render: row => row.lastActiveDate ? fmtDate(row.lastActiveDate) : "never" },
      { label: "Status", render: row => badge(row.status || "active", row.status === "suspended" ? "badge-rose" : "badge-mint") },
      { label: "", render: row => h("div", { class: "actions" },
        actionButton("View", "eye", () => openStudent(row), "btn-soft"),
        can("students.edit") ? actionButton("Edit", "edit", () => editStudent(row), "btn-ghost") : null,
        can("students.suspend") ? actionButton(row.status === "suspended" ? "Reactivate" : "Suspend", row.status === "suspended" ? "refresh" : "lock", () => toggleStatus(row), row.status === "suspended" ? "btn-soft" : "btn-danger") : null
      ) }
    ],
    rows: () => rows,
    emptyTitle: "No students found",
    emptyMessage: "Students appear here automatically when they sign up."
  });
  page.removeChild(page.firstElementChild);
  wrap.appendChild(page);

  async function refresh() {
    try {
      const data = await api.get("/api/admin/students", { limit: 200 });
      rows = data.students || [];
      page.setRows(rows);
    } catch (error) {
      toast.error(error.message, { title: "Could not load students" });
    }
  }
  await refresh();

  async function openStudent(row) {
    const body = h("div", { class: "stack gap-16" }, h("p", { class: "muted small" }, "Loading student…"));
    openDrawer({ title: row.name, subtitle: row.email || row.uid, body, size: "wide" });
    try {
      const data = await api.get("/api/admin/students", { uid: row.uid });
      const student = data.student || {};
      const stats = data.stats || {};
      const sessions = data.watchSessions || [];
      const attempts = data.attempts || [];
      const enrollments = data.enrollments || [];
      clear(body);
      body.append(
        h("div", { class: "row gap-12" }, avatar(student.name || row.name, { size: 48 }),
          h("div", { class: "grow" },
            h("b", { text: student.name || row.name }),
            h("div", { class: "small muted", text: student.email || "" }),
            h("div", { class: "pill-row mt-8" },
              student.exam ? badge(student.exam, "badge-violet") : badge("Exam not set", "badge-amber"),
              student.level ? badge(student.level, "badge-cyan") : badge("Class not set", "badge-amber"),
              student.targetYear ? badge(`Target ${student.targetYear}`, "") : null,
              badge(student.status || "active", student.status === "suspended" ? "badge-rose" : "badge-mint"),
              student.onboarded ? badge("Onboarded", "badge-mint") : badge("Onboarding pending", "badge-amber")
            )
          )
        ),
        h("div", { class: "stat-grid" },
          stat("Level", stats.level || 1), stat("Total XP", fmtNumber(stats.totalXp || 0)),
          stat("Streak", `${stats.streak || 0}d`), stat("Study time", fmtMinutes(stats.studyMinutes || 0)),
          stat("Lectures done", stats.completedLectures || 0), stat("Tests", stats.testsAttempted || 0),
          stat("Best score", stats.bestScore ? `${stats.bestScore}%` : "—"), stat("Daily goal", `${student.dailyGoalMinutes || 60} min`)
        ),
        student.goals ? card("card-flat", h("h4", { text: "Study goals" }), h("p", { class: "small muted", style: "white-space:pre-line", text: student.goals })) : null,
        h("div", null, h("h4", { class: "mb-8", text: "Enrolments" }),
          enrollments.length ? h("div", { class: "stack gap-8" }, ...enrollments.map(e => h("div", { class: "hbar-row" },
            h("span", { class: "mono tiny truncate", text: e.batchId || "—" }), h("span", { class: "tiny muted", text: e.source || "" }), h("b", { class: "tiny", text: e.enrolledAt ? fmtDate(e.enrolledAt) : "" }))))
            : h("p", { class: "muted small", text: "Not enrolled in any batch." })),
        h("div", null, h("h4", { class: "mb-8", text: "Lecture activity" }),
          sessions.length ? h("div", { class: "stack gap-8" }, ...sessions.slice(0, 12).map(s => h("div", { class: "hbar-row" },
            h("span", { class: "mono tiny truncate", text: s.lectureId }),
            h("div", { class: "progress" }, h("span", { style: `width:${s.completed ? 100 : Math.min(100, Math.round((s.watchedSeconds || 0) / 1800 * 100))}%` })),
            h("b", { class: "tiny", text: s.completed ? "completed" : fmtMinutes((s.watchedSeconds || 0) / 60) }))))
            : h("p", { class: "muted small", text: "No lecture activity recorded yet." })),
        h("div", null, h("h4", { class: "mb-8", text: "Test attempts" }),
          attempts.length ? h("div", { class: "stack gap-8" }, ...attempts.slice(0, 12).map(a => h("div", { class: "hbar-row" },
            h("span", { class: "truncate", text: a.testTitle || "Test" }),
            h("div", { class: "progress" }, h("span", { style: `width:${Math.min(100, a.percentage || 0)}%` })),
            h("b", { class: "tiny", text: `${a.score}/${a.maxMarks}` }))))
            : h("p", { class: "muted small", text: "No test attempts yet." })),
        h("p", { class: "tiny faint", text: `Joined ${student.createdAt ? fmtDateTime(student.createdAt) : "—"} · Last active ${student.lastActiveDate || "never"} · ${data.feedbackCount || 0} feedback item(s)` })
      );
    } catch (error) {
      clear(body);
      body.appendChild(alertBox(error.message, { tone: "danger" }));
    }
  }

  function stat(label, value) {
    return h("div", { class: "card stat-card" }, h("small", { text: label }), h("strong", { text: String(value) }));
  }

  async function toggleStatus(row) {
    const next = row.status === "suspended" ? "active" : "suspended";
    if (next === "suspended") {
      const confirmed = await confirmDialog({ title: "Suspend this student?", message: `${row.name} will be signed out of the app until reactivated. Their data is kept.`, confirmText: "Suspend", danger: true });
      if (!confirmed) return;
    }
    try {
      await api.put("/api/admin/students", { uid: row.uid, status: next });
      toast.success(next === "suspended" ? "Student suspended." : "Student reactivated.");
      await refresh();
    } catch (error) { toast.error(error.message); }
  }

  async function editStudent(row) {
    let detail = {};
    try { detail = (await api.get("/api/admin/students", { uid: row.uid })).student || {}; } catch { /* use list row */ }
    openFormDrawer({
      title: "Edit student",
      subtitle: row.email || row.uid,
      fields: [
        { key: "name", label: "Display name", required: true, span: 2 },
        { key: "exam", label: "Target exam", type: "select", options: ["JEE", "NEET"] },
        { key: "classLevel", label: "Academic class", type: "select", options: ["Class 11", "Class 12", "Dropper"] },
        { key: "dailyGoalMinutes", label: "Daily study target (minutes)", type: "number", min: 5, max: 960 }
      ],
      values: { name: detail.name || row.name, exam: detail.exam || "", classLevel: detail.level || "", dailyGoalMinutes: detail.dailyGoalMinutes || 60 },
      submitLabel: "Save changes",
      onSubmit: async data => {
        const payload = { uid: row.uid, name: data.name, dailyGoalMinutes: data.dailyGoalMinutes };
        if (data.exam !== undefined) payload.exam = data.exam;
        if (data.classLevel !== undefined) payload.classLevel = data.classLevel;
        await api.put("/api/admin/students", payload);
        toast.success("Student updated.");
        await refresh();
      }
    });
  }

  return wrap;
}

export { clear, alertBox, icon };
