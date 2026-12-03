/** Admin: tests, question bank and results management — aligned to /api/content/* and /api/admin/results. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { toast } from "../../core/toast.js";
import { can } from "../../core/store.js";
import { navigate } from "../../core/router.js";
import { pageHead, badge, card, alertBox, field } from "../../core/format-extra.js";
import { adminTablePage, actionButton, openFormDrawer } from "./shared.js";
import { openModal, confirmDialog } from "../../core/modal.js";
import { fmtDateTime, fmtNumber } from "../../core/format.js";

const EXAMS = ["JEE", "NEET"];
const LEVELS = ["Class 11", "Class 12", "Dropper"];
const STATUSES = ["draft", "published", "archived"];
const DIFFICULTIES = ["Easy", "Medium", "Hard"];

export const QUESTION_TYPES = [
  { id: "single", label: "Single correct MCQ" },
  { id: "multiple", label: "Multiple correct MCQ" },
  { id: "numerical", label: "Numerical answer" },
  { id: "integer", label: "Integer answer" },
  { id: "truefalse", label: "True / False" },
  { id: "assertion", label: "Assertion and Reason" },
  { id: "match", label: "Match the following" }
];

/* ------------------------------------------------------------------- tests */
export async function renderAdminTests() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Assessment",
    title: "Tests",
    subtitle: "Publish tests with scheduling windows, negative marking and server-side scoring. Results and ranks come only from real attempts."
  }));

  let batches = [];
  try { batches = (await api.get("/api/content/batches")).items || []; } catch { /* optional */ }

  const TEST_FIELDS = [
    { key: "title", label: "Test title", required: true, span: 2 },
    { key: "description", label: "Description", type: "textarea", span: 2 },
    { key: "instructions", label: "Instructions shown to students", type: "textarea", span: 2 },
    { key: "subject", label: "Subject" },
    { key: "exam", label: "Exam category", type: "select", options: EXAMS },
    { key: "classLevel", label: "Academic class", type: "select", options: LEVELS },
    { key: "batchId", label: "Batch", type: "select", options: batches.map(b => ({ value: b.id, label: b.name })), hint: "Optional — restricts visibility to this batch when Visibility = batch." },
    { key: "durationMin", label: "Duration (minutes)", type: "number", min: 1, max: 1440, default: 60, required: true },
    { key: "maxMarks", label: "Maximum marks", type: "number", min: 0, max: 100000, default: 0, hint: "0 = sum of question marks." },
    { key: "passingMarks", label: "Passing marks", type: "number", min: 0, max: 100000, default: 0 },
    { key: "negativeMarking", label: "Negative marking enabled", type: "checkbox", default: true },
    { key: "difficulty", label: "Difficulty", type: "select", options: DIFFICULTIES, default: "Medium" },
    { key: "visibility", label: "Visibility", type: "select", options: [{ value: "all", label: "All students" }, { value: "batch", label: "Batch students only" }], default: "all" },
    { key: "startAt", label: "Opens at", type: "datetime", hint: "Leave empty to open immediately." },
    { key: "endAt", label: "Closes at", type: "datetime", hint: "Leave empty for no closing time." },
    { key: "resultAt", label: "Results visible from", type: "datetime", hint: "Leave empty to release immediately after submission." },
    { key: "accessCode", label: "Access code (optional)", hint: "Only students who redeem this code can open the test." },
    { key: "status", label: "Status", type: "select", options: STATUSES, default: "draft", span: 2 }
  ];

  let rows = [];
  const page = adminTablePage({
    title: "",
    subtitle: "",
    searchPlaceholder: "Search tests…",
    filters: [{ key: "status", label: "All statuses", options: STATUSES }],
    columns: [
      { label: "Test", render: row => h("div", { style: "min-width:200px" }, h("b", { text: row.title }), h("div", { class: "tiny muted", text: [row.subject, row.exam, row.classLevel].filter(Boolean).join(" · ") || "—" })) },
      { label: "Questions", render: row => fmtNumber(row.totalQuestions || 0), numeric: true },
      { label: "Duration", render: row => `${row.durationMin || 0} min`, numeric: true },
      { label: "Marks", render: row => row.maxMarks ? `${row.maxMarks}${row.passingMarks ? ` (pass ${row.passingMarks})` : ""}` : "from questions", numeric: true },
      { label: "Negative", render: row => badge(row.negativeMarking ? "On" : "Off", row.negativeMarking ? "badge-amber" : "badge-rose") },
      { label: "Window", render: row => row.startAt || row.endAt ? `${row.startAt ? fmtDateTime(row.startAt) : "open"} → ${row.endAt ? fmtDateTime(row.endAt) : "no end"}` : "Always open" },
      { label: "Results", render: row => row.resultAt ? fmtDateTime(row.resultAt) : "Immediate" },
      { label: "Status", render: row => badge(row.status, statusTone(row.status)) },
      { label: "", render: row => h("div", { class: "actions" },
        actionButton("Questions", "list", () => navigate(`/admin/questions?testId=${row.id}`), "btn-soft"),
        row.status !== "published" && can("tests.publish")
          ? actionButton("Publish", "check", () => quick(row, { status: "published" }), "btn-soft") : null,
        row.status === "published" && can("tests.publish")
          ? actionButton("Unpublish", "eye-off", () => quick(row, { status: "draft" }), "btn-ghost") : null,
        can("tests.edit") ? actionButton("Edit", "edit", () => editTest(row)) : null,
        can("tests.delete") ? actionButton("Delete", "trash", () => deleteTest(row), "btn-danger") : null
      ) }
    ],
    rows: () => rows,
    emptyTitle: "No tests yet",
    emptyMessage: "Create your first test, then add questions to it."
  });
  page.removeChild(page.firstElementChild);
  wrap.appendChild(page);

  if (can("tests.create")) {
    const create = h("button", { class: "btn btn-primary", type: "button" }, icon("plus"), "New test");
    create.addEventListener("click", () => editTest(null));
    page.querySelector(".toolbar").appendChild(create);
  }

  async function refresh() {
    try {
      const data = await api.get("/api/content/tests", { limit: 200 });
      rows = data.items || [];
      page.setRows(rows);
    } catch (error) { toast.error(error.message, { title: "Could not load tests" }); }
  }
  await refresh();

  async function quick(row, patch) {
    try {
      // Send ONLY the changed field: the server treats a single-key {status}
      // update as a publish action, which needs tests.publish rather than
      // tests.edit. Adding `title` here made publish fail for a manager who was
      // granted publishing but not editing.
      await api.put(`/api/content/tests/${row.id}`, patch);
      toast.success(patch.status === "published" ? "Test published." : "Test moved back to draft.");
      await refresh();
    } catch (error) { toast.error(error.message); }
  }

  function editTest(row) {
    openFormDrawer({
      title: row ? "Edit test" : "New test",
      subtitle: "Marks, negative marking and ranks are computed on the server when students submit.",
      fields: TEST_FIELDS,
      values: row || {},
      wide: true,
      submitLabel: row ? "Save changes" : "Create test",
      onSubmit: async data => {
        const payload = {};
        for (const [key, value] of Object.entries(data)) {
          if (value === undefined) continue;
          if (value === "" && !["startAt", "endAt", "resultAt", "accessCode", "maxMarks", "passingMarks"].includes(key)) continue;
          payload[key] = value;
        }
        if (row) {
          await api.put(`/api/content/tests/${row.id}`, payload);
          toast.success("Test saved.");
          await refresh();
        } else {
          const created = await api.post("/api/content/tests", payload);
          toast.success("Test created. Add questions next.");
          navigate(`/admin/questions?testId=${created.id}`);
        }
      }
    });
  }

  async function deleteTest(row) {
    const confirmed = await confirmDialog({ title: "Delete this test?", message: `"${row.title}" and its questions will be removed. Submitted results are kept for the audit trail.`, confirmText: "Delete", danger: true });
    if (!confirmed) return;
    try {
      await api.del(`/api/content/tests/${row.id}`);
      toast.success("Test deleted.");
      await refresh();
    } catch (error) { toast.error(error.message); }
  }

  return wrap;
}

function statusTone(status) {
  if (status === "published" || status === "sent" || status === "active") return "badge-mint";
  if (status === "archived" || status === "revoked" || status === "suspended") return "badge-rose";
  return "badge-amber";
}

/* --------------------------------------------------------------- questions */
export async function renderAdminQuestions(ctx) {
  const wrap = h("div", { class: "stack gap-16" });
  const initialTest = ctx?.query?.testId || "";
  wrap.appendChild(pageHead({
    eyebrow: "Assessment",
    title: "Question bank",
    subtitle: "Seven question types, graded on the server. Add questions one at a time or paste a JSON/CSV batch."
  }));

  let tests = [];
  try { tests = (await api.get("/api/content/tests", { limit: 200 })).items || []; } catch { /* optional */ }
  const testOptions = tests.map(t => ({ value: t.id, label: t.title }));

  const testSelect = h("select", { class: "select filter-select", "aria-label": "Filter by test" },
    h("option", { value: "", text: "All tests" }),
    ...tests.map(t => h("option", { value: t.id, text: t.title, selected: t.id === initialTest }))
  );

  let rows = [];
  const page = adminTablePage({
    title: "",
    subtitle: "",
    searchPlaceholder: "Search questions…",
    columns: [
      { label: "Question", render: row => h("div", { style: "min-width:260px" }, h("div", { class: "clamp-2 small", text: row.text }), h("div", { class: "tiny muted", text: [typeLabel(row.type), row.subject, row.difficulty].filter(Boolean).join(" · ") })) },
      { label: "Test", render: row => tests.find(t => t.id === row.testId)?.title || row.testId || "—" },
      { label: "Type", render: row => badge(typeLabel(row.type), "badge-cyan") },
      { label: "Correct", render: row => h("code", { class: "tiny", style: "font-size:.95em", text: formatAnswer(row.answer) }) },
      { label: "Marks", render: row => `+${row.marks ?? 0}${row.negativeMarks ? ` / ${row.negativeMarks}` : ""}`, numeric: true },
      { label: "", render: row => h("div", { class: "actions" },
        can("questions.manage") ? actionButton("Edit", "edit", () => editQuestion(row)) : null,
        can("questions.manage") ? actionButton("Delete", "trash", () => deleteQuestion(row), "btn-danger") : null
      ) }
    ],
    rows: () => rows,
    emptyTitle: "No questions yet",
    emptyMessage: "Add questions manually or import a batch."
  });
  page.removeChild(page.firstElementChild);
  wrap.appendChild(page);

  const toolbar = page.querySelector(".toolbar");
  toolbar.insertBefore(testSelect, toolbar.children[1] || null);
  if (can("questions.manage")) {
    const addBtn = h("button", { class: "btn btn-primary", type: "button" }, icon("plus"), "New question");
    addBtn.addEventListener("click", () => editQuestion(null));
    toolbar.appendChild(addBtn);
    const bulkBtn = h("button", { class: "btn btn-soft", type: "button" }, icon("upload"), "Bulk import");
    bulkBtn.addEventListener("click", openBulkImport);
    toolbar.appendChild(bulkBtn);
  }

  testSelect.addEventListener("change", refresh);
  async function refresh() {
    try {
      const data = await api.get("/api/content/questions", { testId: testSelect.value || undefined });
      rows = data.items || [];
      page.setRows(rows);
    } catch (error) { toast.error(error.message, { title: "Could not load questions" }); }
  }
  await refresh();

  function editQuestion(row) {
    const fields = [
      { key: "testId", label: "Test", type: "select", options: testOptions, required: true, hint: "A question always belongs to one test." },
      { key: "type", label: "Question type", type: "select", options: QUESTION_TYPES.map(t => ({ value: t.id, label: t.label })), default: "single", required: true },
      { key: "text", label: "Question text", type: "textarea", required: true, span: 2, max: 4000 },
      { key: "options", label: "Options (one per line, A–D)", type: "textarea", span: 2, hint: "Required for MCQ, multiple, true/false, assertion and match. Not used for numerical/integer." },
      { key: "answer", label: "Correct answer", span: 2, hint: "MCQ: option letter (B) · multiple: letters separated by commas (A,C) · true/false: A for True · numerical: number · match: A-1, B-2" },
      { key: "explanation", label: "Explanation / solution", type: "textarea", span: 2 },
      { key: "subject", label: "Subject" },
      { key: "chapter", label: "Chapter" },
      { key: "difficulty", label: "Difficulty", type: "select", options: DIFFICULTIES, default: "Medium" },
      { key: "marks", label: "Marks", type: "number", min: 0, max: 100, step: "0.5", default: 4 },
      { key: "negativeMarks", label: "Negative marks (magnitude)", type: "number", min: 0, max: 10, step: "0.5", default: 1, hint: "Deducted for a wrong answer, e.g. 1." },
      { key: "image", label: "Image URL", type: "url" }
    ];
    openFormDrawer({
      title: row ? "Edit question" : "New question",
      subtitle: "Correct answers are stored server-side and only released with the result.",
      fields,
      values: row ? { ...row, options: Array.isArray(row.options) ? row.options.map(o => typeof o === "string" ? o : o.text).join("\n") : "", answer: Array.isArray(row.answer) ? row.answer.join(", ") : row.answer } : {},
      wide: true,
      submitLabel: row ? "Save changes" : "Add question",
      onSubmit: async data => {
        const payload = normaliseQuestion(data);
        if (row) await api.put(`/api/content/questions/${row.id}`, payload);
        else await api.post("/api/content/questions", payload);
        toast.success(row ? "Question saved." : "Question added.");
        await refresh();
      }
    });
  }

  function normaliseQuestion(data) {
    const payload = { ...data };
    if (typeof payload.options === "string") {
      payload.options = payload.options.split("\n").map(line => line.trim()).filter(Boolean).map(line => line.replace(/^\*+\s*/, ""));
    }
    if (payload.type === "multiple" || payload.type === "assertion") {
      payload.answer = String(payload.answer || "").split(",").map(s => s.trim()).filter(Boolean);
    }
    if (payload.type === "numerical" || payload.type === "integer") payload.answer = Number(payload.answer);
    if (payload.options && !payload.options.length) delete payload.options;
    return payload;
  }

  async function deleteQuestion(row) {
    const confirmed = await confirmDialog({ title: "Delete this question?", message: "It will be removed from its test. Past results are unaffected.", confirmText: "Delete", danger: true });
    if (!confirmed) return;
    try {
      await api.del(`/api/content/questions/${row.id}`);
      toast.success("Question deleted.");
      await refresh();
    } catch (error) { toast.error(error.message); }
  }

  function openBulkImport() {
    const targetSelect = h("select", { class: "select" },
      h("option", { value: "", text: "Choose a test…" }),
      ...tests.map(t => h("option", { value: t.id, text: t.title, selected: t.id === testSelect.value }))
    );
    const area = h("textarea", { class: "textarea", rows: 14, style: "font-family:var(--font-mono);font-size:12px" });
    area.value = JSON.stringify([
      { Type: "single", Text: "Which of the following is a vector quantity?", Options: ["Speed", "Velocity", "Mass", "Temperature"], Answer: "B", Marks: 4, NegativeMarks: 1, Explanation: "Velocity has both magnitude and direction.", Difficulty: "Easy", Subject: "Physics" },
      { Type: "truefalse", Text: "Light can travel through a vacuum.", Options: ["True", "False"], Answer: "A", Marks: 4, NegativeMarks: 1, Difficulty: "Easy", Subject: "Physics" },
      { Type: "integer", Text: "What is 7 × 8?", Answer: 56, Marks: 4, NegativeMarks: 1, Difficulty: "Easy", Subject: "Maths" }
    ], null, 2);
    let modal;
    const importBtn = h("button", { class: "btn btn-primary", type: "button" }, "Import");
    modal = openModal({
      title: "Bulk import questions",
      subtitle: "Paste a JSON array (recommended) or CSV with headers Type, Text, Options, Answer, Marks, NegativeMarks, Explanation, Difficulty, Subject, Chapter.",
      body: h("div", { class: "stack gap-12" },
        field({ label: "Import into", input: targetSelect }),
        field({ label: "Questions", input: area }),
        h("p", { class: "tiny faint", text: "Options is a JSON array of strings in order (A, B, C, …). Answer uses option letters for MCQ, a number for numerical/integer, A/B for true-false, and letter pairs for match." })
      ),
      footer: () => [h("button", { class: "btn btn-ghost", type: "button", onclick: () => modal.close() }, "Cancel"), importBtn]
    });
    importBtn.addEventListener("click", async () => {
      if (!targetSelect.value) { toast.error("Choose the test to import into."); return; }
      if (!area.value.trim()) { toast.error("Paste some questions first."); return; }
      importBtn.disabled = true;
      importBtn.textContent = "Importing…";
      try {
        const result = await api.post("/api/content/questions", { bulk: area.value, testId: targetSelect.value });
        toast.success(`Imported ${result.total || 0} question(s).`);
        if (result.errors?.length) toast.error(result.errors.slice(0, 3).join(" "), { title: `${result.errors.length} row(s) skipped`, duration: 9000 });
        modal.close();
        testSelect.value = targetSelect.value;
        await refresh();
      } catch (error) {
        toast.error(error.message);
      } finally {
        importBtn.disabled = false;
        importBtn.textContent = "Import";
      }
    });
  }

  return wrap;
}

function typeLabel(type) {
  return QUESTION_TYPES.find(t => t.id === type)?.label || type || "—";
}

function formatAnswer(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/* ------------------------------------------------------------------ results */
export async function renderAdminResults() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Assessment",
    title: "Results",
    subtitle: "Every submitted attempt with server-computed scores. Ranks appear only when a test has enough comparable attempts."
  }));

  let tests = [];
  try { tests = (await api.get("/api/content/tests", { limit: 200 })).items || []; } catch { /* optional */ }

  const testSelect = h("select", { class: "select filter-select", "aria-label": "Filter by test" },
    h("option", { value: "", text: "All tests" }),
    ...tests.map(t => h("option", { value: t.id, text: t.title }))
  );

  let rows = [];
  const page = adminTablePage({
    title: "",
    subtitle: "",
    searchPlaceholder: "Search by student or test…",
    columns: [
      { label: "Student", render: row => h("div", { style: "min-width:180px" }, h("b", { text: row.studentName || "Student" }), h("div", { class: "tiny muted truncate", text: row.studentEmail || row.studentUid || "" })) },
      { label: "Test", render: row => row.testTitle || "—" },
      { label: "Submitted", render: row => row.submittedAt ? fmtDateTime(row.submittedAt) : "In progress" },
      { label: "Score", render: row => `${row.score ?? 0}/${row.maxMarks ?? 0}`, numeric: true },
      { label: "Accuracy", render: row => `${row.accuracy ?? 0}%`, numeric: true },
      { label: "C / W / S", render: row => `${row.correct ?? 0} / ${row.incorrect ?? 0} / ${row.unattempted ?? 0}`, numeric: true },
      { label: "Time", render: row => row.timeSpentSec ? `${Math.round(row.timeSpentSec / 60)}m` : "—", numeric: true },
      { label: "Rank", render: row => row.rank ? `#${row.rank}` : h("span", { class: "tiny faint", title: "Not enough comparable attempts", text: "—" }), numeric: true },
      { label: "Released", render: row => badge(row.released ? "Yes" : "Held", row.released ? "badge-mint" : "badge-amber") },
      { label: "", render: row => h("div", { class: "actions" },
        actionButton("View", "eye", () => viewAttempt(row), "btn-soft"),
        can("tests.results") ? actionButton(row.released ? "Hold" : "Release", row.released ? "eye-off" : "send", () => toggleRelease(row), "btn-ghost") : null
      ) }
    ],
    rows: () => rows,
    emptyTitle: "No results yet",
    emptyMessage: "Results appear here as soon as students submit tests."
  });
  page.removeChild(page.firstElementChild);
  wrap.appendChild(page);
  const toolbar = page.querySelector(".toolbar");
  toolbar.insertBefore(testSelect, toolbar.children[1] || null);
  testSelect.addEventListener("change", refresh);

  async function refresh() {
    try {
      const data = await api.get("/api/admin/results", { testId: testSelect.value || undefined });
      rows = (data.items || []).filter(item => item.submittedAt);
      page.setRows(rows);
    } catch (error) { toast.error(error.message, { title: "Could not load results" }); }
  }
  await refresh();

  async function toggleRelease(row) {
    try {
      await api.put("/api/admin/results", { id: row.id, released: !row.released });
      toast.success(row.released ? "Result held — students no longer see the detailed solution." : "Result released.");
      await refresh();
    } catch (error) { toast.error(error.message); }
  }

  async function viewAttempt(row) {
    const { openDrawer } = await import("../../core/modal.js");
    const body = h("div", { class: "stack gap-12" }, h("p", { class: "muted small" }, "Loading attempt…"));
    openDrawer({ title: row.testTitle || "Attempt", subtitle: `${row.studentName || "Student"} · ${row.studentEmail || ""}`, body, size: "wide" });
    try {
      const data = await api.get("/api/admin/results", { id: row.id });
      const attempt = data.item || {};
      clear(body);
      body.append(
        h("div", { class: "stat-grid" },
          stat("Score", `${attempt.score ?? 0}/${attempt.maxMarks ?? 0}`), stat("Percentage", `${attempt.percentage ?? 0}%`),
          stat("Accuracy", `${attempt.accuracy ?? 0}%`), stat("Rank", attempt.rank ? `#${attempt.rank}` : "n/a"),
          stat("Percentile", attempt.percentile !== null && attempt.percentile !== undefined ? attempt.percentile : "n/a"), stat("Time", attempt.timeSpentSec ? `${Math.round(attempt.timeSpentSec / 60)}m` : "—")
        ),
        h("p", { class: "tiny faint", text: `Attempt ${attempt.id} · started ${fmtDateTime(attempt.startedAt)} · submitted ${fmtDateTime(attempt.submittedAt)} · ${attempt.released ? "released to student" : "held"}` })
      );
      if (attempt.review?.length) {
        body.appendChild(h("div", { class: "stack gap-8" }, ...attempt.review.map((qr, index) => h("div", { class: "review-item" },
          h("div", { class: "row between gap-8" }, h("b", { text: `Q${qr.number || index + 1}` }), badge(qr.verdict || "—", qr.verdict === "correct" ? "badge-mint" : qr.verdict === "partial" ? "badge-amber" : qr.verdict === "incorrect" ? "badge-rose" : "")),
          h("p", { class: "small", text: qr.text || "" }),
          h("p", { class: "tiny muted", text: `Student: ${formatAnswer(qr.studentAnswer)} · Correct: ${formatAnswer(qr.correctAnswer)} · ${qr.marksAwarded === null ? `max +${qr.marks}` : `awarded ${qr.marksAwarded}`}` }),
          qr.explanation ? h("p", { class: "tiny muted", text: `Explanation: ${qr.explanation}` }) : null
        ))));
      } else {
        body.appendChild(alertBox("Per-question detail is only available with the 'Manage results' permission.", { tone: "info" }));
      }
    } catch (error) {
      clear(body);
      body.appendChild(alertBox(error.message, { tone: "danger" }));
    }
  }

  return wrap;
}

function stat(label, value) {
  return h("div", { class: "card stat-card" }, h("small", { text: label }), h("strong", { text: String(value) }));
}

export { clear, card };
