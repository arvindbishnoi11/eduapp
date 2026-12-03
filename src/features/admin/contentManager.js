/**
 * Generic admin content manager for batches, series, lectures, banners,
 * notifications and access codes. Field schemas are declarative; every write goes
 * through the permission-checked content API.
 */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { toast } from "../../core/toast.js";
import { can } from "../../core/store.js";
import {
  badge, emptyState, adminTablePage, openFormDrawer, actionButton
} from "./shared.js";
import { confirmDialog } from "../../core/modal.js";
import { fmtDateTime, fmtDate, statusTone } from "../../core/format.js";

const EXAMS = ["JEE", "NEET"];
const LEVELS = ["Class 11", "Class 12", "Dropper"];
const STATUSES = ["draft", "published", "archived"];
const ACCESS_TYPES = [
  { value: "public", label: "Public — everyone" }, { value: "free", label: "Free batch" },
  { value: "secret", label: "Secret code batch" }, { value: "invite", label: "Invite only" },
  { value: "private", label: "Private" }, { value: "premium", label: "Premium (payments off)" }
];
const PLACEMENTS = [
  { value: "home_hero", label: "Homepage hero" }, { value: "dashboard", label: "Dashboard" },
  { value: "tests", label: "Test page" }, { value: "batch", label: "Batch page" },
  { value: "lecture", label: "Lecture page" }, { value: "series", label: "Series page" },
  { value: "results", label: "Results page" }, { value: "sidebar", label: "Sidebar" },
  { value: "notifications", label: "Notification area" }
];
const AUDIENCES = [
  { value: "all", label: "Everyone" }, { value: "jee", label: "JEE students" }, { value: "neet", label: "NEET students" },
  { value: "class11", label: "Class 11" }, { value: "class12", label: "Class 12" }, { value: "dropper", label: "Droppers" },
  { value: "batch", label: "A specific batch" }, { value: "student", label: "A specific student" }
];

export async function renderAdminContent({ params }, resource) {
  const wrap = h("div", { class: "stack gap-16" });

  // Every dropdown source loads in parallel — sequential awaits made each admin
  // page feel like it was stuck on a slow connection.
  const needsBatches = ["series", "lectures", "banners", "notifications", "codes"].includes(resource);
  const [batchData, testData, seriesData, studentData] = await Promise.all([
    needsBatches ? api.get("/api/content/batches").catch(() => null) : null,
    resource === "codes" ? api.get("/api/content/tests", { limit: 200 }).catch(() => null) : null,
    ["lectures", "codes"].includes(resource) ? api.get("/api/content/series").catch(() => null) : null,
    resource === "notifications" ? api.get("/api/admin/students", { limit: 200 }).catch(() => null) : null
  ]);
  const batches = batchData?.items || [];
  const series = seriesData?.items || [];
  const students = studentData?.students || [];
  const tests = testData?.items || [];

  const configs = {
    batches: () => ({
      title: "Batches",
      subtitle: "Create unlimited batches. Access type controls who can open them; secret batches need a code.",
      endpoint: "/api/content/batches",
      createPermission: "batches.create",
      searchPlaceholder: "Search batches…",
      filters: [
        { key: "accessType", label: "All access types", options: ACCESS_TYPES },
        { key: "status", label: "All statuses", options: STATUSES }
      ],
      load: async () => (await api.get("/api/content/batches")).items || [],
      columns: [
        { label: "Batch", render: row => h("div", null, h("b", { text: row.name }), h("div", { class: "tiny muted", text: [row.exam, row.classLevel, row.targetYear].filter(Boolean).join(" · ") || "—" })) },
        { label: "Teacher", render: row => row.teacher || "—" },
        { label: "Access", render: row => badge(row.accessType, row.accessType === "public" || row.accessType === "free" ? "badge-mint" : "badge-amber") },
        { label: "Status", render: row => badge(row.status, statusTone(row.status)) },
        { label: "Window", render: row => row.startDate ? `${fmtDate(row.startDate)}${row.endDate ? ` → ${fmtDate(row.endDate)}` : ""}` : "—" }
      ],
      rowActions: row => [
        can("batches.publish")
          ? row.status !== "published"
            ? actionButton("Publish", "check", () => quickUpdate(config.endpoint, row.id, { status: "published" }, refresh), "btn-soft")
            : actionButton("Unpublish", "eye-off", () => quickUpdate(config.endpoint, row.id, { status: "draft" }, refresh), "btn-ghost")
          : null,
        can("batches.edit") ? actionButton("Edit", "edit", () => openEditor(config, row, refresh)) : null,
        can("batches.delete") ? actionButton("Delete", "trash", () => removeItem(config, row, refresh), "btn-danger") : null
      ],
      fields: [
        { key: "name", label: "Batch name", required: true, max: 120, span: 2 },
        { key: "description", label: "Description", type: "textarea", span: 2 },
        { key: "exam", label: "Exam category", type: "select", options: EXAMS },
        { key: "classLevel", label: "Academic class", type: "select", options: LEVELS },
        { key: "targetYear", label: "Target year", placeholder: "2027" },
        { key: "language", label: "Language", placeholder: "English" },
        { key: "teacher", label: "Teacher name" },
        { key: "thumbnail", label: "Thumbnail URL", type: "url", span: 2 },
        { key: "banner", label: "Banner URL", type: "url", span: 2 },
        { key: "startDate", label: "Start date", type: "date" },
        { key: "endDate", label: "End date", type: "date" },
        { key: "accessType", label: "Access type", type: "select", options: ACCESS_TYPES, default: "public" },
        { key: "status", label: "Publication status", type: "select", options: STATUSES, default: "draft" },
        { key: "price", label: "Price (optional — payments are not enabled)", placeholder: "Free" },
        { key: "sortOrder", label: "Sort order", type: "number", min: 0, default: 0 },
        { key: "announcement", label: "Announcement", type: "textarea", span: 2, hint: "Shown at the top of the batch page." }
      ]
    }),

    series: () => ({
      title: "Lecture series",
      subtitle: "Create a subject-wise series, choose its exam and class, then add lectures inside it. Lectures inherit the series subject, chapter, teacher and batch automatically.",
      endpoint: "/api/content/series",
      createPermission: "series.manage",
      searchPlaceholder: "Search series…",
      filters: [{ key: "status", label: "All statuses", options: STATUSES }],
      load: async () => (await api.get("/api/content/series")).items || [],
      columns: [
        { label: "Series", render: row => h("div", null, h("b", { text: row.title }), h("div", { class: "tiny muted", text: [row.subject, row.chapter, row.topic].filter(Boolean).join(" · ") || "—" })) },
        { label: "Batch", render: row => batches.find(b => b.id === row.batchId)?.name || "Standalone" },
        { label: "Teacher", render: row => row.teacher || "—" },
        { label: "Status", render: row => badge(row.status, statusTone(row.status)) }
      ],
      rowActions: row => [
        row.status !== "published" && can("lectures.publish")
          ? actionButton("Publish", "check", () => quickUpdate("/api/content/series", row.id, { status: "published" }, refresh), "btn-soft")
          : null,
        can("series.manage") ? actionButton("Edit", "edit", () => openEditor(config, row, refresh)) : null,
        can("series.manage") ? actionButton("Delete", "trash", () => removeItem(config, row, refresh), "btn-danger") : null
      ],
      fields: [
        { key: "title", label: "Series title", required: true, span: 2 },
        { key: "description", label: "Description", type: "textarea", span: 2 },
        { key: "batchId", label: "Batch", type: "select", options: batches.map(b => ({ value: b.id, label: b.name })), hint: "Optional — standalone series are open to everyone." },
        { key: "teacher", label: "Teacher" },
        { key: "subject", label: "Subject name", required: true, placeholder: "Physics / Chemistry / Mathematics / Biology" },
        { key: "chapter", label: "Chapter / unit" },
        { key: "topic", label: "Topic (optional)" },
        { key: "exam", label: "Exam category", type: "select", options: EXAMS },
        { key: "classLevel", label: "Academic class", type: "select", options: LEVELS },
        { key: "thumbnail", label: "Thumbnail URL", type: "url", span: 2 },
        { key: "banner", label: "Banner URL", type: "url", span: 2 },
        { key: "status", label: "Publication status", type: "select", options: STATUSES, default: "draft" },
        { key: "sortOrder", label: "Sort order", type: "number", min: 0, default: 0 }
      ]
    }),

    lectures: () => ({
      title: "Lectures",
      subtitle: "Paste a YouTube video link. No YouTube Data API key is needed — the video plays through the embedded YouTube player. Choose a series and its subject, class and batch are attached automatically.",
      endpoint: "/api/content/lectures",
      createPermission: "lectures.create",
      searchPlaceholder: "Search lectures…",
      filters: [
        { key: "status", label: "All statuses", options: STATUSES },
        { key: "seriesId", label: "All series", options: series.map(s => ({ value: s.id, label: s.title })) }
      ],
      load: async () => (await api.get("/api/content/lectures", { limit: 500 })).items || [],
      columns: [
        { label: "Lecture", render: row => h("div", { class: "row gap-12" },
          row.thumbnail ? h("img", { src: row.thumbnail, alt: "", style: "width:56px;height:32px;object-fit:cover;border-radius:6px;flex:none" }) : null,
          h("div", { style: "min-width:0" }, h("b", { class: "truncate", style: "display:block", text: row.title }), h("div", { class: "tiny muted", text: [row.subject, row.chapter].filter(Boolean).join(" · ") || row.youtubeId || "—" }))
        ) },
        { label: "Series", render: row => series.find(s => s.id === row.seriesId)?.title || "—" },
        { label: "Duration", render: row => row.durationSec ? `${Math.round(row.durationSec / 60)}m` : "—" },
        { label: "XP/min", render: row => row.xpRate || "default" },
        { label: "Status", render: row => badge(row.status, statusTone(row.status)) }
      ],
      rowActions: row => [
        row.status !== "published" && can("lectures.publish")
          ? actionButton("Publish", "check", () => quickUpdate("/api/content/lectures", row.id, { status: "published" }, refresh), "btn-soft")
          : null,
        can("lectures.edit") ? actionButton("Edit", "edit", () => openEditor(config, row, refresh)) : null,
        can("lectures.delete") ? actionButton("Delete", "trash", () => removeItem(config, row, refresh), "btn-danger") : null
      ],
      fields: [
        { key: "title", label: "Lecture title", required: true, span: 2 },
        { key: "url", label: "YouTube URL", required: true, span: 2, hint: "Watch, Shorts, embed or youtu.be links are all accepted." },
        { key: "description", label: "Description", type: "textarea", span: 2 },
        { key: "seriesId", label: "Add to series", type: "select", options: series.map(s => ({ value: s.id, label: `${s.subject || "Subject"} · ${s.title}` })) , hint: "Select the series first. Subject, chapter, teacher and batch are inherited automatically." },
        { key: "batchId", label: "Batch", type: "select", options: batches.map(b => ({ value: b.id, label: b.name })) },
        { key: "teacher", label: "Teacher" },
        { key: "subject", label: "Subject override (optional)", hint: "Leave blank to use the selected series subject." },
        { key: "chapter", label: "Chapter override (optional)", hint: "Leave blank to use the selected series chapter." },
        { key: "number", label: "Lecture number", type: "number", min: 0, default: 0 },
        { key: "durationSec", label: "Duration (seconds)", type: "number", min: 0, default: 0, hint: "Leave 0 to use the player's duration." },
        { key: "xpRate", label: "XP per minute override", type: "number", min: 0, max: 100, hint: "0 = platform default (5 XP/min)." },
        { key: "thumbnail", label: "Thumbnail URL", type: "url", span: 2 },
        { key: "resources", label: "Resources", type: "textarea", span: 2, hint: "One per line: Label | https://… (or an internal path like /lectures)." },
        { key: "status", label: "Publication status", type: "select", options: STATUSES, default: "draft" },
        { key: "sortOrder", label: "Sort order", type: "number", min: 0, default: 0 }
      ]
    }),

    banners: () => ({
      title: "Banners",
      subtitle: "Place promotional banners anywhere in the app with scheduling and audience targeting.",
      endpoint: "/api/content/banners",
      createPermission: "banners.create",
      searchPlaceholder: "Search banners…",
      filters: [
        { key: "placement", label: "All placements", options: PLACEMENTS },
        { key: "audience", label: "All audiences", options: AUDIENCES }
      ],
      load: async () => (await api.get("/api/content/banners")).items || [],
      columns: [
        { label: "Banner", render: row => h("div", null, h("b", { text: row.title }), row.subtitle ? h("div", { class: "tiny muted", text: row.subtitle }) : null) },
        { label: "Placement", render: row => badge(row.placement || "—", "badge-cyan") },
        { label: "Audience", render: row => row.audience || "all" },
        { label: "Link", render: row => row.destination || "—" },
        { label: "Clicks", render: row => `${row.clicks || 0} / ${row.impressions || 0}`, numeric: true },
        { label: "Active", render: row => badge(row.active ? "Active" : "Off", row.active ? "badge-mint" : "badge-rose") },
        { label: "Window", render: row => row.startDate || row.endDate ? `${row.startDate ? fmtDate(row.startDate) : "any"} → ${row.endDate ? fmtDate(row.endDate) : "no end"}` : "Always" }
      ],
      rowActions: row => [
        actionButton(row.active ? "Deactivate" : "Activate", row.active ? "eye-off" : "check", () => quickUpdate("/api/content/banners", row.id, { active: !row.active, title: row.title }, refresh), "btn-soft"),
        can("banners.edit") ? actionButton("Edit", "edit", () => openEditor(config, row, refresh)) : null,
        can("banners.delete") ? actionButton("Delete", "trash", () => removeItem(config, row, refresh), "btn-danger") : null
      ],
      fields: [
        { key: "title", label: "Banner title", required: true, span: 2 },
        { key: "subtitle", label: "Subtitle", span: 2 },
        { key: "image", label: "Image URL", type: "url", span: 2 },
        { key: "mobileImage", label: "Mobile image URL", type: "url", span: 2 },
        { key: "ctaText", label: "CTA text", placeholder: "Explore now" },
        { key: "destination", label: "Destination (internal path)", placeholder: "/batches/abc_123", hint: "Internal deep links only, e.g. /tests or /batches/{id}. Access is verified before opening." },
        { key: "placement", label: "Placement", type: "select", options: PLACEMENTS, default: "dashboard" },
        { key: "audience", label: "Target audience", type: "select", options: AUDIENCES, default: "all" },
        { key: "batchId", label: "Target batch", type: "select", options: batches.map(b => ({ value: b.id, label: b.name })) },
        { key: "exam", label: "Exam category", type: "select", options: EXAMS },
        { key: "classLevel", label: "Academic class", type: "select", options: LEVELS },
        { key: "startDate", label: "Start date", type: "date" },
        { key: "endDate", label: "End date", type: "date" },
        { key: "priority", label: "Priority", type: "number", min: 0, max: 1000, default: 0, hint: "Higher priority banners sort first." },
        { key: "active", label: "Active", type: "checkbox", default: true },
        { key: "newTab", label: "Open in new tab", type: "checkbox", default: false }
      ]
    }),

    notifications: () => ({
      title: "Notifications",
      subtitle: "Send immediately or schedule. Target everyone, an exam, a class, a batch or one student.",
      endpoint: "/api/content/notifications",
      createPermission: "notifications.create",
      searchPlaceholder: "Search notifications…",
      filters: [{ key: "status", label: "All statuses", options: [{ value: "sent", label: "Sent" }, { value: "scheduled", label: "Scheduled" }] }],
      load: async () => (await api.get("/api/content/notifications")).items || [],
      columns: [
        { label: "Notification", render: row => h("div", { style: "min-width:220px" }, h("b", { text: row.title }), h("div", { class: "tiny muted clamp-2", text: row.message || "" })) },
        { label: "Audience", render: row => row.audience === "student" ? `Student ${row.studentUid || ""}` : row.audience === "batch" ? `Batch ${batches.find(b => b.id === row.batchId)?.name || row.batchId || ""}` : (row.audience || "all") },
        { label: "Link", render: row => row.link || "—" },
        { label: "Delivery", render: row => badge(row.sendAt && row.sendAt > new Date().toISOString() ? "Scheduled" : "Sent", row.sendAt && row.sendAt > new Date().toISOString() ? "badge-amber" : "badge-mint") },
        { label: "Created", render: row => fmtDateTime(row.createdAt) }
      ],
      rowActions: row => [
        can("notifications.create") ? actionButton("Edit", "edit", () => openEditor(config, row, refresh)) : null,
        can("notifications.create") ? actionButton("Delete", "trash", () => removeItem(config, row, refresh), "btn-danger") : null
      ],
      onSubmit: data => {
        // Scheduling: a SendAt in the future keeps the notification queued; otherwise it sends now.
        return { ...data, sendNow: !data.sendAt };
      },
      fields: [
        { key: "title", label: "Title", required: true, span: 2 },
        { key: "message", label: "Message", type: "textarea", span: 2 },
        { key: "audience", label: "Target audience", type: "select", options: AUDIENCES, default: "all" },
        { key: "studentUid", label: "Target student", type: "select", options: students.map(s => ({ value: s.uid, label: `${s.name} (${s.email || s.uid})` })), hint: "Only used when audience is 'A specific student'." },
        { key: "batchId", label: "Target batch", type: "select", options: batches.map(b => ({ value: b.id, label: b.name })) },
        { key: "exam", label: "Exam category", type: "select", options: EXAMS },
        { key: "classLevel", label: "Academic class", type: "select", options: LEVELS },
        { key: "link", label: "Deep link", placeholder: "/tests" },
        { key: "priority", label: "Priority", type: "select", options: ["low", "normal", "high", "urgent"], default: "normal" },
        { key: "icon", label: "Icon name", placeholder: "bell" },
        { key: "image", label: "Image URL", type: "url" },
        { key: "sendAt", label: "Schedule for (leave empty to send now)", type: "datetime" },
        { key: "expiresAt", label: "Expiry", type: "datetime" }
      ]
    }),

    codes: () => ({
      title: "Access codes",
      subtitle: "Generate codes for secret batches, series, special tests or campaigns. Codes are never exposed through any public API.",
      endpoint: "/api/content/codes",
      createPermission: "codes.generate",
      searchPlaceholder: "Search codes…",
      filters: [{ key: "active", label: "All", options: [{ value: "true", label: "Active" }, { value: "false", label: "Revoked" }] }],
      load: async () => (await api.get("/api/content/codes")).items || [],
      columns: [
        { label: "Code", render: row => h("code", { class: "mono", style: "letter-spacing:.14em;font-weight:700", text: row.code }) },
        { label: "Unlocks", render: row => row.batchId ? `Batch ${batches.find(b => b.id === row.batchId)?.name || row.batchId}` : row.testId ? `Test ${row.testId}` : row.seriesId ? `Series ${row.seriesId}` : row.campaign || "Campaign" },
        { label: "Uses", render: row => `${row.usedCount}${row.maxUses ? ` / ${row.maxUses}` : ""}`, numeric: true },
        { label: "Type", render: row => badge(row.oneTime ? "One-time" : "Multi-use", row.oneTime ? "badge-amber" : "badge-cyan") },
        { label: "Expires", render: row => row.expiresAt ? fmtDate(row.expiresAt) : "Never" },
        { label: "Status", render: row => badge(row.active ? "Active" : "Revoked", row.active ? "badge-mint" : "badge-rose") }
      ],
      rowActions: row => [
        actionButton("Copy", "copy", () => { navigator.clipboard?.writeText(row.code).then(() => toast.success("Code copied."), () => toast.info(row.code)); }, "btn-soft"),
        !can("codes.expiry") ? null : row.active
          ? actionButton("Revoke", "eye-off", () => quickUpdate("/api/content/codes", row.id, { active: false }, refresh), "btn-ghost")
          : actionButton("Reactivate", "refresh", () => quickUpdate("/api/content/codes", row.id, { active: true }, refresh), "btn-soft"),
        can("codes.revoke") ? actionButton("Delete", "trash", () => removeItem(config, row, refresh), "btn-danger") : null
      ],
      fields: [
        { key: "batchId", label: "Unlock batch", type: "select", options: batches.map(b => ({ value: b.id, label: b.name })) },
        { key: "seriesId", label: "Unlock series", type: "select", options: series.map(s => ({ value: s.id, label: s.title })) },
        { key: "testId", label: "Unlock test", type: "select", options: tests.map(t => ({ value: t.id, label: t.title })) },
        { key: "campaign", label: "Campaign name", placeholder: "Diwali offer" },
        { key: "code", label: "Custom code (optional)", placeholder: "Auto-generated if empty", hint: "Uppercase letters and digits, up to 24 characters." },
        { key: "maxUses", label: "Maximum uses", type: "number", min: 1, max: 100000, default: 50 },
        { key: "oneTime", label: "One-time use", type: "checkbox", default: false },
        { key: "expiresAt", label: "Expiry date", type: "date" },
        { key: "studentUid", label: "Restrict to student UID", placeholder: "Optional", span: 2, hint: "When set, only that student can redeem this code." },
        { key: "notes", label: "Internal notes", type: "textarea", span: 2 }
      ]
    })
  };

  const build = configs[resource];
  if (!build) {
    wrap.appendChild(emptyState({ title: "Unknown content type", message: `No manager is configured for "${resource}".`, iconName: "alert" }));
    return wrap;
  }

  const config = build();
  let rows = [];

  const page = adminTablePage({
    title: config.title,
    subtitle: config.subtitle,
    searchPlaceholder: config.searchPlaceholder,
    filters: config.filters,
    actions: can(config.createPermission) || !config.createPermission
      ? [h("button", { class: "btn btn-primary", type: "button", onclick: () => openEditor(config, null, refresh) }, icon("plus"), `New ${config.title.replace(/s$/, "")}`)]
      : [],
    columns: [
      ...config.columns,
      { label: "", render: row => h("div", { class: "actions" }, ...(config.rowActions(row).filter(Boolean))) }
    ],
    rows: () => rows,
    emptyTitle: `No ${config.title.toLowerCase()} yet`,
    emptyMessage: "Create the first one with the button above."
  });

  wrap.appendChild(page);

  async function refresh() {
    try {
      rows = await config.load();
      page.setRows(rows);
    } catch (error) {
      toast.error(error.message, { title: "Could not load" });
    }
  }

  await refresh();
  page.refresh = refresh;

  return wrap;
}

async function quickUpdate(endpoint, id, patch, refresh) {
  try {
    await api.put(`${endpoint}/${id}`, patch);
    toast.success("Updated.");
    await refresh();
  } catch (error) {
    toast.error(error.message);
  }
}

function openEditor(config, row, refresh) {
  const isNew = !row;
  const fields = config.fields;
  const values = {};
  if (row) {
    for (const field of fields) values[field.key] = row[field.key] ?? "";
  }
  openFormDrawer({
    title: isNew ? `New ${config.title.replace(/s$/, "")}` : `Edit ${config.title.replace(/s$/, "")}`,
    subtitle: config.subtitle,
    fields,
    values,
    wide: fields.length > 8,
    submitLabel: isNew ? "Create" : "Save changes",
    onSubmit: async raw => {
      const data = config.onSubmit ? config.onSubmit(raw) : raw;
      const payload = {};
      for (const [key, value] of Object.entries(data)) {
        if (value === "" || value === undefined) continue;
        payload[key] = value;
      }
      if (isNew) {
        const created = await api.post(config.endpoint, payload);
        toast.success(created.id ? "Created." : "Created.");
      } else {
        await api.put(`${config.endpoint}/${row.id}`, payload);
        toast.success("Saved.");
      }
      await refresh();
    }
  });
}

async function removeItem(config, row, refresh) {
  const label = row.name || row.title || row.code || "this record";
  const confirmed = await confirmDialog({
    title: "Delete this record?",
    message: `"${label}" will be permanently removed. Students lose access immediately.`,
    confirmText: "Delete",
    danger: true
  });
  if (!confirmed) return;
  try {
    await api.del(`${config.endpoint}/${row.id}`);
    toast.success("Deleted.");
    await refresh();
  } catch (error) {
    toast.error(error.message);
  }
}

export { clear };
