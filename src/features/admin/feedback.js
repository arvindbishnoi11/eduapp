/** Admin: feedback inbox with statuses, replies and assignment — matches /api/admin/feedback. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { toast } from "../../core/toast.js";
import { can } from "../../core/store.js";
import { pageHead, badge, avatar, alertBox, field } from "../../core/format-extra.js";
import { adminTablePage, actionButton } from "./shared.js";
import { openDrawer, confirmDialog } from "../../core/modal.js";
import { fmtDateTime, fmtRelative } from "../../core/format.js";

const STATUSES = ["New", "Under Review", "In Progress", "Resolved", "Rejected"];
const PRIORITIES = ["Low", "Normal", "High", "Urgent"];

function statusTone(status) {
  const value = String(status || "New").toLowerCase();
  if (value === "resolved") return "badge-mint";
  if (value === "in progress" || value === "under review") return "badge-amber";
  if (value === "rejected") return "badge-rose";
  return "badge-blue";
}

export async function renderAdminFeedback() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Support",
    title: "Feedback",
    subtitle: "Read student reports, change their status and reply. Replies are visible to the student immediately."
  }));

  let rows = [];
  let statuses = STATUSES;
  let categories = [];
  const page = adminTablePage({
    title: "",
    subtitle: "",
    searchPlaceholder: "Search feedback…",
    filters: [
      { key: "status", label: "All statuses", options: STATUSES },
      { key: "category", label: "All categories", options: [] }
    ],
    columns: [
      { label: "Student", render: row => h("div", { class: "row gap-12" }, avatar(row.studentName || "S", { size: 30, soft: true }), h("div", { style: "min-width:0" }, h("b", { class: "truncate", style: "display:block", text: row.studentName || "Student" }), h("div", { class: "tiny muted truncate", text: row.studentEmail || row.studentUid || "" }))) },
      { label: "Subject", render: row => h("div", { style: "min-width:220px" }, h("b", { class: "clamp-1", style: "display:block", text: row.subject || "—" }), h("div", { class: "tiny muted clamp-1", text: row.description || "" })) },
      { label: "Category", render: row => row.category || "—" },
      { label: "Priority", render: row => badge(row.priority || "Normal", row.priority === "Urgent" ? "badge-rose" : row.priority === "High" ? "badge-amber" : "") },
      { label: "Status", render: row => badge(row.status || "New", statusTone(row.status)) },
      { label: "Reply", render: row => row.reply ? badge("Replied", "badge-mint") : badge("Pending", "badge-amber") },
      { label: "Assigned", render: row => row.assignedTo || "—" },
      { label: "Received", render: row => h("span", { title: fmtDateTime(row.createdAt), text: fmtRelative(row.createdAt) }) },
      { label: "", render: row => h("div", { class: "actions" }, actionButton("Open", "eye", () => openItem(row), "btn-soft")) }
    ],
    rows: () => rows,
    emptyTitle: "No feedback yet",
    emptyMessage: "Student feedback and support requests appear here."
  });
  page.removeChild(page.firstElementChild);
  wrap.appendChild(page);

  async function refresh() {
    try {
      const data = await api.get("/api/admin/feedback");
      rows = data.items || [];
      statuses = data.statuses || STATUSES;
      categories = data.categories || [];
      page.setRows(rows);
      const selects = page.querySelectorAll(".filter-select");
      if (selects[0]) { const cur = selects[0].value; clear(selects[0]); selects[0].append(h("option", { value: "", text: "All statuses" }), ...statuses.map(s => h("option", { value: s, text: s, selected: s === cur }))); }
      if (selects[1]) { const cur = selects[1].value; clear(selects[1]); selects[1].append(h("option", { value: "", text: "All categories" }), ...categories.map(s => h("option", { value: s, text: s, selected: s === cur }))); }
    } catch (error) { toast.error(error.message, { title: "Could not load feedback" }); }
  }
  await refresh();

  async function openItem(row) {
    const body = h("div", { class: "stack gap-12" });
    const drawer = openDrawer({ title: row.subject || "Feedback", subtitle: `${row.studentName || "Student"} · ${row.category || ""}`, body, size: "wide" });

    const statusSelect = h("select", { class: "select", "aria-label": "Status", disabled: !can("feedback.resolve") }, ...statuses.map(s => h("option", { value: s, text: s, selected: s === (row.status || "New") })));
    const prioritySelect = h("select", { class: "select", "aria-label": "Priority" }, ...PRIORITIES.map(p => h("option", { value: p, text: p, selected: p === (row.priority || "Normal") })));
    const assignedInput = h("input", { class: "input", value: row.assignedTo || "", placeholder: "Team member email or name", maxlength: "120" });
    const replyArea = h("textarea", { class: "textarea", rows: 6, maxlength: "4000", placeholder: "Write a reply the student will see…", disabled: !can("feedback.reply") }, row.reply || "");
    const notesArea = h("textarea", { class: "textarea", rows: 3, maxlength: "2000", placeholder: "Internal notes — never shown to the student" }, row.internalNotes || "");
    const save = h("button", { class: "btn btn-primary", type: "button" }, icon("send"), "Save");
    const remove = h("button", { class: "btn btn-danger", type: "button" }, icon("trash"), "Delete");
    const errorEl = h("p", { class: "field-error", role: "alert" });

    save.addEventListener("click", async () => {
      save.disabled = true;
      errorEl.textContent = "";
      try {
        const payload = { id: row.id };
        if (can("feedback.resolve") && statusSelect.value !== row.status) payload.status = statusSelect.value;
        if (can("feedback.reply")) {
          if (replyArea.value.trim() !== (row.reply || "")) payload.reply = replyArea.value.trim();
          if (assignedInput.value.trim() !== (row.assignedTo || "")) payload.assignedTo = assignedInput.value.trim();
        }
        if (prioritySelect.value !== (row.priority || "Normal")) payload.priority = prioritySelect.value;
        if (notesArea.value.trim() !== (row.internalNotes || "")) payload.internalNotes = notesArea.value.trim();
        if (Object.keys(payload).length === 1) { toast.info("Nothing to save — no fields changed."); return; }
        await api.put("/api/admin/feedback", payload);
        toast.success("Feedback updated.");
        await refresh();
      } catch (error) {
        errorEl.textContent = error.message;
      } finally {
        save.disabled = false;
      }
    });

    remove.addEventListener("click", async () => {
      if (!can("feedback.delete")) { toast.error("You need the 'Delete inappropriate feedback' permission."); return; }
      const confirmed = await confirmDialog({ title: "Delete this feedback?", message: "This permanently removes the report and any reply. Prefer 'Rejected' unless the content is abusive.", confirmText: "Delete", danger: true });
      if (!confirmed) return;
      try {
        await api.del("/api/admin/feedback", { id: row.id });
        toast.success("Feedback deleted.");
        drawer.close();
        await refresh();
      } catch (error) { toast.error(error.message); }
    });

    body.append(
      h("div", { class: "row between gap-12", style: "flex-wrap:wrap" },
        h("div", { class: "row gap-12" }, avatar(row.studentName || "S", { size: 36, soft: true }),
          h("div", null, h("b", { text: row.studentName || "Student" }), h("div", { class: "tiny muted", text: row.studentEmail || row.studentUid || "" }))),
        badge(row.status || "New", statusTone(row.status))
      ),
      h("p", { class: "tiny muted", text: `Received ${fmtDateTime(row.createdAt)} · Category: ${row.category || "—"} · Priority: ${row.priority || "Normal"}${row.relatedType ? ` · Related: ${row.relatedType} ${row.relatedId || ""}` : ""}` }),
      h("div", { class: "card card-flat" }, h("p", { class: "small", style: "white-space:pre-line", text: row.description || "" }),
        row.screenshot ? h("a", { class: "text-link tiny", href: row.screenshot, target: "_blank", rel: "noopener" }, "Open attached screenshot", icon("external-link")) : null),
      h("hr", { class: "divider" }),
      h("div", { class: "form-grid" },
        field({ label: "Status", input: statusSelect, hint: can("feedback.resolve") ? "" : "Needs the 'Resolve / reopen feedback' permission." }),
        field({ label: "Priority", input: prioritySelect }),
        field({ label: "Assigned to", input: assignedInput }),
        field({ label: "Internal notes", input: notesArea })
      ),
      can("feedback.reply") ? field({ label: "Reply to student", input: replyArea }) : alertBox("You can update the status but not reply. Ask the Super Admin for the 'Respond to feedback' permission.", { tone: "info" }),
      errorEl,
      h("div", { class: "row between gap-8", style: "flex-wrap:wrap" },
        can("feedback.delete") ? remove : h("span"),
        h("div", { class: "row gap-8" },
          h("button", { class: "btn btn-ghost", type: "button", onclick: () => drawer.close() }, "Close"),
          save)
      )
    );
  }

  return wrap;
}

export { clear, icon };
