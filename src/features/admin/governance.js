/** Admin governance: administrators, audit log, platform settings, diagnostics — aligned to /api/admin/*. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { toast } from "../../core/toast.js";
import { state, isSuperAdmin } from "../../core/store.js";
import { pageHead, emptyState, badge, avatar, card, alertBox, field, tabs } from "../../core/format-extra.js";
import { adminTablePage, actionButton, openFormDrawer } from "./shared.js";
import { fmtDateTime, fmtRelative } from "../../core/format.js";
import { openModal, confirmDialog } from "../../core/modal.js";

/* ------------------------------------------------------------------- admins */
export async function renderAdminAdmins() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Governance",
    title: "Administrators",
    subtitle: "Grant staff access with permission presets. Every change is recorded in the audit log and enforced by the server on each request."
  }));

  let rows = [];
  let presets = [];
  let allPermissions = [];

  const page = adminTablePage({
    title: "",
    subtitle: "",
    searchPlaceholder: "Search admins…",
    columns: [
      { label: "Admin", render: row => h("div", { class: "row gap-12" }, avatar(row.name || row.email || "A", { size: 32, soft: true }), h("div", { style: "min-width:0" }, h("b", { class: "truncate", style: "display:block", text: row.name || row.email }), h("div", { class: "tiny muted truncate", text: row.email || "" }))) },
      { label: "Role", render: row => row.isSuper ? badge("Super Admin", "badge-violet") : badge(row.role || "admin", "badge-cyan") },
      { label: "Permissions", render: row => row.isSuper ? h("span", { class: "tiny muted", text: "All (permanent)" }) : h("span", { class: "tiny muted", title: (row.permissions || []).join(", "), text: `${(row.permissions || []).length} granted` }) },
      { label: "Status", render: row => badge(row.status || "active", row.status === "suspended" ? "badge-rose" : "badge-mint") },
      { label: "Last login", render: row => row.lastLoginAt ? fmtRelative(row.lastLoginAt) : "never" },
      { label: "Added", render: row => row.createdAt ? fmtRelative(row.createdAt) : "—" },
      { label: "", render: row => h("div", { class: "actions" },
        row.isSuper ? h("span", { class: "tiny faint", text: "Protected" }) : null,
        !row.isSuper && canManage() ? actionButton("Edit", "edit", () => editAdmin(row)) : null,
        !row.isSuper && canManage() ? actionButton(row.status === "suspended" ? "Reactivate" : "Suspend", row.status === "suspended" ? "refresh" : "lock", () => toggleAdmin(row), row.status === "suspended" ? "btn-soft" : "btn-danger") : null,
        !row.isSuper && canManage() ? actionButton("Remove", "trash", () => removeAdmin(row), "btn-danger") : null
      ) }
    ],
    rows: () => rows,
    emptyTitle: "No administrators yet",
    emptyMessage: "Add staff members with a permission preset."
  });
  page.removeChild(page.firstElementChild);
  wrap.appendChild(page);

  const canManage = () => isSuperAdmin();

  if (canManage()) {
    const add = h("button", { class: "btn btn-primary", type: "button" }, icon("plus"), "Add administrator");
    add.addEventListener("click", () => editAdmin(null));
    page.querySelector(".toolbar").appendChild(add);
  }

  async function refresh() {
    try {
      const data = await api.get("/api/admin/admins");
      const superEmail = String(data.superAdminEmail || "").toLowerCase();
      rows = (data.admins || []).map(a => ({ ...a, isSuper: String(a.email || "").toLowerCase() === superEmail }));
      presets = data.presets || [];
      allPermissions = data.allPermissions || [];
      page.setRows(rows);
    } catch (error) { toast.error(error.message, { title: "Could not load admins" }); }
  }
  await refresh();

  function editAdmin(row) {
    const presetOptions = presets.filter(p => p.id !== "custom").map(p => ({ value: p.id, label: `${p.label} (${p.permissions.length})` }));
    const fields = [
      { key: "email", label: "Email address", required: !row, span: 2, hint: row ? "Email cannot be changed — remove and re-add instead." : "The person must sign in with this Firebase/Google email.", disabled: Boolean(row) },
      { key: "name", label: "Display name" },
      { key: "role", label: "Role label", placeholder: "admin", hint: "Free text shown in the admin list." },
      { key: "preset", label: "Permission preset", type: "select", options: presetOptions, default: "student_support", hint: "Pick a preset, then fine-tune with the custom list below." },
      { key: "status", label: "Status", type: "select", options: ["active", "suspended"], default: "active" },
      { key: "permissions", label: "Custom permissions (comma-separated keys)", type: "textarea", span: 2, hint: `Overrides the preset when filled. Known keys: ${allPermissions.length ? allPermissions.join(", ") : "loaded after save"}` },
      { key: "notes", label: "Internal notes", type: "textarea", span: 2 }
    ];
    openFormDrawer({
      title: row ? "Edit administrator" : "Add administrator",
      subtitle: row ? row.email : "Permissions are resolved on the server for every admin request.",
      fields,
      values: row ? { email: row.email, name: row.name, role: row.role, status: row.status, notes: row.notes, permissions: (row.permissions || []).join(", ") } : {},
      onSubmit: async data => {
        const payload = {};
        if (data.name) payload.name = data.name;
        if (data.role) payload.role = data.role;
        if (data.notes) payload.notes = data.notes;
        const custom = String(data.permissions || "").split(",").map(s => s.trim()).filter(Boolean);
        if (row) {
          payload.id = row.id;
          // Only send what actually changed. Sending a preset while merely
          // renaming an administrator used to overwrite their granted
          // permissions with the dropdown's default preset.
          const before = (row.permissions || []).join(",");
          if (custom.join(",") !== before) payload.permissions = custom;
          else if (data.preset && data.preset !== row.preset) payload.preset = data.preset;
          // Status changes are separate actions on the server; do them explicitly.
          const action = data.status && data.status !== row.status
            ? (data.status === "suspended" ? "suspend" : "reactivate")
            : null;
          const hasChanges = Object.keys(payload).length > 1;
          if (hasChanges) await api.put("/api/admin/admins", payload);
          if (action) await api.put("/api/admin/admins", { id: row.id, action });
          if (!hasChanges && !action) { toast.info("Nothing changed."); return; }
          toast.success("Administrator updated.");
        } else {
          if (!data.email) throw new Error("Email address is required.");
          if (custom.length) payload.permissions = custom;
          else if (data.preset) payload.preset = data.preset;
          await api.post("/api/admin/admins", { email: data.email, ...payload });
          toast.success("Administrator added.");
        }
        await refresh();
      }
    });
  }

  async function toggleAdmin(row) {
    const action = row.status === "suspended" ? "reactivate" : "suspend";
    if (action === "suspend") {
      const confirmed = await confirmDialog({ title: "Suspend this administrator?", message: `${row.email} will lose admin access immediately.`, confirmText: "Suspend", danger: true });
      if (!confirmed) return;
    }
    try {
      await api.put("/api/admin/admins", { id: row.id, action });
      toast.success(action === "suspend" ? "Administrator suspended." : "Administrator reactivated.");
      await refresh();
    } catch (error) { toast.error(error.message); }
  }

  async function removeAdmin(row) {
    const confirmed = await confirmDialog({ title: "Remove administrator access?", message: `${row.email} will lose admin access immediately. Their student account (if any) is unaffected.`, confirmText: "Remove", danger: true });
    if (!confirmed) return;
    try {
      await api.del("/api/admin/admins", { id: row.id });
      toast.success("Administrator removed.");
      await refresh();
    } catch (error) { toast.error(error.message); }
  }

  return wrap;
}

/* --------------------------------------------------------------------- audit */
export async function renderAdminAudit() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Governance",
    title: "Audit log",
    subtitle: "A record of every administrative action: who did what, when, from where, and whether it was allowed."
  }));

  let rows = [];
  let actions = [];
  const page = adminTablePage({
    title: "",
    subtitle: "",
    searchPlaceholder: "Search audit entries…",
    filters: [{ key: "action", label: "All actions", options: [] }],
    columns: [
      { label: "When", render: row => h("span", { class: "tiny", text: fmtDateTime(row.at) }) },
      { label: "Admin", render: row => h("div", null, h("b", { text: row.actorEmail || "system" }), h("div", { class: "tiny muted", text: row.actorUid || "" })) },
      { label: "Action", render: row => badge(row.action || "—", /failed|denied|rejected/.test(row.action) ? "badge-rose" : "badge-cyan") },
      { label: "Target", render: row => `${row.targetType || "—"}${row.targetId ? ` · ${row.targetId}` : ""}` },
      { label: "IP", render: row => h("span", { class: "tiny muted", text: row.ip || "—" }) },
      { label: "", render: row => actionButton("Details", "eye", () => showDetail(row), "btn-soft") }
    ],
    rows: () => rows,
    emptyTitle: "No audit entries yet",
    emptyMessage: "Administrative actions appear here automatically."
  });
  page.removeChild(page.firstElementChild);
  wrap.appendChild(page);

  async function refresh() {
    try {
      const data = await api.get("/api/admin/audit", { limit: 200 });
      rows = (data.rows || []).map(r => ({
        id: r.ID, at: r.At, actorUid: r.ActorUid, actorEmail: r.ActorEmail, action: r.Action,
        targetType: r.TargetType, targetId: r.TargetId, detail: r.Detail, ip: r.IP
      }));
      actions = data.actions || [];
      page.setRows(rows);
      const select = page.querySelector(".filter-select");
      if (select && actions.length) {
        const current = select.value;
        clear(select);
        select.append(h("option", { value: "", text: "All actions" }), ...actions.map(a => h("option", { value: a, text: a, selected: a === current })));
      }
    } catch (error) { toast.error(error.message, { title: "Could not load audit log" }); }
  }
  await refresh();

  function showDetail(row) {
    let detail = row.detail;
    try { detail = typeof detail === "string" ? JSON.parse(detail) : detail; } catch { /* keep string */ }
    openModal({
      title: row.action,
      subtitle: `${row.actorEmail || "system"} · ${fmtDateTime(row.at)}`,
      body: h("div", { class: "stack gap-12" },
        h("div", { class: "keyvalue" },
          h("div", null, h("small", { text: "Actor" }), h("b", { text: row.actorEmail || "system" })),
          h("div", null, h("small", { text: "Target" }), h("b", { text: `${row.targetType || "—"} ${row.targetId || ""}`.trim() })),
          h("div", null, h("small", { text: "IP" }), h("b", { text: row.ip || "—" })),
          h("div", null, h("small", { text: "Entry" }), h("b", { class: "mono", text: row.id || "—" }))
        ),
        h("pre", { class: "code-block", style: "max-height:40vh;overflow:auto;font-size:12px;line-height:1.5" }, JSON.stringify(detail, null, 2))
      )
    });
  }

  return wrap;
}

/* ------------------------------------------------------------------ settings */
export async function renderAdminSettings(ctx) {
  const tab = ctx?.query?.tab || "levels";
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Governance",
    title: "Platform settings",
    subtitle: "Levels, XP, achievements, feature flags, homepage sections and permission presets. Only the Super Admin can save changes; the server enforces this."
  }));

  let settings = null;
  try {
    settings = await api.get("/api/admin/settings");
  } catch (error) {
    wrap.appendChild(alertBox(`Could not load settings: ${error.message}`, { tone: "danger" }));
    return wrap;
  }
  const editable = Boolean(settings.editable);
  if (!editable) {
    wrap.appendChild(alertBox("You can view these settings but only the Super Admin can change them.", { tone: "warning" }));
  }

  const tabBar = tabs([
    { id: "levels", label: "Levels and XP" },
    { id: "achievements", label: "Achievements" },
    { id: "features", label: "Feature flags" },
    { id: "homepage", label: "Homepage" },
    { id: "presets", label: "Permission presets" }
  ], { selected: Math.max(0, ["levels", "achievements", "features", "homepage", "presets"].indexOf(tab)), onChange: item => {
    history.replaceState(null, "", `/admin/settings?tab=${item.id}`);
    renderTab(item.id);
  } });
  wrap.appendChild(tabBar);

  const body = h("div", { class: "stack gap-16" });
  wrap.appendChild(body);

  function renderTab(id) {
    clear(body);
    if (id === "levels") body.appendChild(levelsTab());
    else if (id === "achievements") body.appendChild(achievementsTab());
    else if (id === "features") body.appendChild(featuresTab());
    else if (id === "homepage") body.appendChild(homepageTab());
    else body.appendChild(presetsTab());
  }

  function saveButton(label, onClick) {
    const btn = h("button", { class: "btn btn-primary", type: "button", disabled: !editable, title: editable ? "" : "Super Admin only" }, icon("save"), label);
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try { await onClick(); toast.success("Settings saved."); }
      catch (error) { toast.error(error.message); }
      finally { btn.disabled = !editable; }
    });
    return btn;
  }

  function levelsTab() {
    const el = h("div", { class: "stack gap-12" });
    const levels = (settings.levels || []).map(l => ({ ...l }));

    const ladder = h("div", { class: "card stack gap-8", style: "padding:16px" });
    ladder.append(h("h3", { text: "Level ladder" }),
      h("p", { class: "muted small", text: "A student reaches a level when total XP crosses its threshold. Beyond the last level, the ladder continues with growing gaps so progress never stops." }));
    const rowFor = level => h("div", { class: "row gap-8", style: "align-items:center" },
      h("b", { class: "mono", style: "width:36px", text: `L${level.level}` }),
      h("input", { class: "input", value: level.name || "", placeholder: "Level name", "aria-label": `Level ${level.level} name`, style: "flex:1", oninput: e => { level.name = e.target.value; } }),
      h("input", { class: "input", type: "number", min: 0, value: level.xp ?? 0, "aria-label": `Level ${level.level} XP threshold`, style: "width:140px", oninput: e => { level.xp = Number(e.target.value); } }),
      h("span", { class: "tiny muted", text: "XP" })
    );
    for (const level of levels) ladder.appendChild(rowFor(level));
    const addLevel = h("button", { class: "btn btn-soft btn-sm", type: "button" }, icon("plus"), "Add level");
    addLevel.addEventListener("click", () => {
      const last = levels[levels.length - 1] || { level: 0, xp: 0 };
      const prev = levels[levels.length - 2];
      const gap = prev ? Math.max(50, (last.xp - prev.xp) * 2) : 100;
      levels.push({ level: last.level + 1, name: `Level ${last.level + 1}`, xp: last.xp + gap });
      ladder.insertBefore(rowFor(levels[levels.length - 1]), addLevel);
    });
    ladder.appendChild(addLevel);
    el.appendChild(ladder);

    const rules = settings.xpRules || {};
    const xpPerMin = h("input", { class: "input", type: "number", min: 0, max: 100, value: String(rules.xpPerMinute ?? 5) });
    const dailyCap = h("input", { class: "input", type: "number", min: 50, max: 100000, value: String(rules.dailyXpLimit ?? 4000) });
    const maxChunk = h("input", { class: "input", type: "number", min: 10, max: 600, value: String(rules.maxChunkSeconds ?? 90) });
    const minChunk = h("input", { class: "input", type: "number", min: 0, max: 60, value: String(rules.minChunkSeconds ?? 4) });
    const gap = h("input", { class: "input", type: "number", min: 10, max: 3600, value: String(rules.maxHeartbeatGapSeconds ?? 240) });
    const completionPct = h("input", { class: "input", type: "number", min: 50, max: 100, value: String(Math.round((rules.completionRatio ?? 0.9) * 100)) });
    const spacing = h("input", { class: "input", type: "number", min: 1, max: 60, value: String(rules.minHeartbeatSpacingSeconds ?? 3) });
    el.appendChild(card("",
      h("h3", { class: "mb-8", text: "XP rules and anti-cheat" }),
      h("p", { class: "muted small mb-12", text: "Applied by the server to every heartbeat. Changing these never rewrites XP already awarded." }),
      h("div", { class: "form-grid" },
        field({ label: "XP per verified minute", input: xpPerMin, hint: "Default 5." }),
        field({ label: "Daily XP cap per student", input: dailyCap, hint: "Default 4000." }),
        field({ label: "Max seconds credited per heartbeat", input: maxChunk, hint: "Longer claims are clamped to real elapsed time." }),
        field({ label: "Min seconds per heartbeat", input: minChunk, hint: "Shorter claims are ignored (seek noise)." }),
        field({ label: "Max heartbeat gap (seconds)", input: gap, hint: "A later heartbeat starts a new session; the gap is not credited." }),
        field({ label: "Lecture completed at (%)", input: completionPct, hint: "Default 90." }),
        field({ label: "Min spacing between credited heartbeats (s)", input: spacing })
      )
    ));

    el.appendChild(h("div", { class: "row", style: "justify-content:flex-end" }, saveButton("Save levels and XP", async () => {
      const cleaned = levels.map((l, i) => ({ level: i + 1, name: (l.name || `Level ${i + 1}`).slice(0, 40), xp: Math.max(0, Number(l.xp) || 0) })).sort((a, b) => a.xp - b.xp);
      if (cleaned.length < 2) throw new Error("Provide at least two levels.");
      await api.put("/api/admin/settings", {
        levels: cleaned,
        xpRules: {
          xpPerMinute: Number(xpPerMin.value), dailyXpLimit: Number(dailyCap.value), maxChunkSeconds: Number(maxChunk.value),
          minChunkSeconds: Number(minChunk.value), maxHeartbeatGapSeconds: Number(gap.value),
          completionRatio: Math.min(1, Math.max(0.5, Number(completionPct.value) / 100)), minHeartbeatSpacingSeconds: Number(spacing.value)
        }
      });
    })));
    return el;
  }

  function achievementsTab() {
    const el = h("div", { class: "stack gap-12" });
    const rules = (settings.achievements || []).map(r => ({ ...r }));
    const STAT_KEYS = [
      { value: "completedLectures", label: "Lectures completed" }, { value: "testsAttempted", label: "Tests submitted" },
      { value: "streak", label: "Day streak" }, { value: "totalXp", label: "Total XP" },
      { value: "studyMinutes", label: "Study minutes" }, { value: "perfectScores", label: "Perfect test scores" }
    ];
    const list = h("div", { class: "card stack gap-8", style: "padding:16px" });
    list.append(h("div", { class: "panel-title" }, h("div", null, h("h3", { text: "Achievement rules" }), h("p", { text: "Awarded automatically from real activity on each session load." }))));
    const rowFor = rule => rowEl(rule);
    const rowEl = rule => h("div", { class: "card card-flat row gap-8", style: "flex-wrap:wrap;padding:12px;align-items:center" },
      h("input", { class: "input", value: rule.name || "", placeholder: "Name", "aria-label": "Achievement name", style: "flex:1;min-width:140px", oninput: e => { rule.name = e.target.value; } }),
      h("input", { class: "input", value: rule.description || "", placeholder: "Description", "aria-label": "Achievement description", style: "flex:2;min-width:180px", oninput: e => { rule.description = e.target.value; } }),
      h("select", { class: "select filter-select", "aria-label": "Statistic", onchange: e => { rule.stat = e.target.value; } },
        h("option", { value: "", text: "Built-in rule" }), ...STAT_KEYS.map(k => h("option", { value: k.value, text: k.label, selected: rule.stat === k.value }))),
      h("input", { class: "input", type: "number", min: 1, value: rule.threshold ?? "", placeholder: "≥", "aria-label": "Threshold", style: "width:100px", oninput: e => { rule.threshold = Number(e.target.value); } }),
      h("button", { class: "icon-btn", type: "button", "aria-label": "Remove achievement", onclick: () => { const i = rules.indexOf(rule); if (i >= 0) rules.splice(i, 1); rowEl.remove(); } }, icon("trash"))
    );
    for (const rule of rules) list.appendChild(rowFor(rule));
    const addRule = h("button", { class: "btn btn-soft btn-sm", type: "button" }, icon("plus"), "Add achievement");
    addRule.addEventListener("click", () => {
      const rule = { id: `custom_${Date.now().toString(36)}`, name: "New achievement", description: "", icon: "award", stat: "totalXp", threshold: 1000 };
      rules.push(rule);
      list.insertBefore(rowFor(rule), addRule);
    });
    list.appendChild(addRule);
    el.appendChild(list);
    el.appendChild(h("div", { class: "row", style: "justify-content:flex-end" }, saveButton("Save achievements", async () => {
      const cleaned = rules.map((r, i) => ({ id: String(r.id || `custom_${i}`), name: String(r.name || `Achievement ${i + 1}`).slice(0, 60), description: String(r.description || "").slice(0, 200), icon: String(r.icon || "award"), stat: r.stat || undefined, threshold: r.threshold !== undefined && r.threshold !== "" ? Number(r.threshold) : undefined }));
      await api.put("/api/admin/settings", { achievements: cleaned });
    })));
    return el;
  }

  function featuresTab() {
    const el = h("div", { class: "stack gap-12" });
    const flags = settings.featureFlags || {};
    const catalog = settings.featureFlagCatalog || [];
    const form = h("div", { class: "card stack gap-8", style: "padding:16px" }, h("h3", { text: "Feature flags" }), h("p", { class: "muted small", text: "Hide a whole feature for students without deleting its data." }));
    for (const flag of catalog) {
      form.appendChild(h("label", { class: "checkbox-row" },
        h("input", { type: "checkbox", checked: flags[flag.key] !== false, "data-flag": flag.key }),
        h("span", null, h("b", { text: flag.label }), h("span", { class: "tiny muted", text: ` — ${flag.description}` }))
      ));
    }
    const sound = h("input", { type: "checkbox", checked: settings.levelUpSound !== false });
    const celebration = h("input", { type: "checkbox", checked: settings.celebration !== false });
    form.append(
      h("hr", { class: "divider" }),
      h("label", { class: "checkbox-row" }, sound, h("span", { text: "Level-up sound for students" })),
      h("label", { class: "checkbox-row" }, celebration, h("span", { text: "Level-up celebration animation" }))
    );
    el.appendChild(form);
    el.appendChild(h("div", { class: "row", style: "justify-content:flex-end" }, saveButton("Save feature flags", async () => {
      const next = {};
      for (const input of form.querySelectorAll("input[data-flag]")) next[input.dataset.flag] = input.checked;
      await api.put("/api/admin/settings", { featureFlags: next, levelUpSound: sound.checked, celebration: celebration.checked });
    })));
    return el;
  }

  function homepageTab() {
    const el = h("div", { class: "stack gap-12" });
    const home = settings.homepage || { sections: [], featuredBatchIds: [], featuredSeriesIds: [], announcement: "" };
    const sections = Array.isArray(home.sections) && home.sections.length ? home.sections : (settings.homepageSectionCatalog || []).map(s => ({ ...s, visible: true, order: 0 }));
    const form = h("div", { class: "card stack gap-8", style: "padding:16px" }, h("h3", { text: "Homepage sections" }), h("p", { class: "muted small", text: "Toggle what the public homepage shows." }));
    for (const section of sections) {
      form.appendChild(h("label", { class: "checkbox-row" },
        h("input", { type: "checkbox", checked: section.visible !== false, "data-section": section.id }),
        h("span", null, h("b", { text: section.label }), h("span", { class: "tiny muted", text: ` — ${section.description || ""}` }))
      ));
    }
    const announcement = h("textarea", { class: "textarea", maxlength: "1000", placeholder: "Shown at the top of the homepage when set." }, home.announcement || settings.announcements || "");
    form.append(h("hr", { class: "divider" }), field({ label: "Homepage announcement", input: announcement }));
    el.appendChild(form);
    el.appendChild(h("div", { class: "row", style: "justify-content:flex-end" }, saveButton("Save homepage", async () => {
      const next = sections.map((s, i) => ({ ...s, visible: form.querySelector(`input[data-section="${s.id}"]`)?.checked !== false, order: s.order ?? i }));
      await api.put("/api/admin/settings", { homepage: { sections: next, featuredBatchIds: home.featuredBatchIds || [], featuredSeriesIds: home.featuredSeriesIds || [], announcement: announcement.value.trim() }, announcements: announcement.value.trim() });
    })));
    return el;
  }

  function presetsTab() {
    const el = h("div", { class: "stack gap-12" });
    const all = settings.allPermissions || [];
    const catalog = settings.permissionCatalog || [];
    const custom = { ...(settings.permissionPresets || {}) };
    const builtin = settings.builtinPresets || [];

    el.appendChild(card("", h("h3", { class: "mb-8", text: "Built-in presets" }),
      h("p", { class: "muted small", text: "These ship with the platform and cannot be edited. Create a custom preset below to add to them." }),
      h("div", { class: "pill-row" }, ...builtin.map(p => badge(`${p.label} · ${p.permissions.length}`, "badge-cyan")))
    ));

    const grid = h("div", { class: "split-2" });
    const rowFor = (initialId, permissions) => {
      let currentId = initialId;
      const nameInput = h("input", { class: "input", value: currentId, "aria-label": "Preset id", style: "font-weight:600", title: "Preset id (lowercase, underscores)" });
      nameInput.addEventListener("change", () => {
        const next = nameInput.value.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_");
        if (!next || (next !== currentId && custom[next])) { nameInput.value = currentId; toast.error(next ? "That preset id already exists." : "Preset id cannot be empty."); return; }
        if (next !== currentId) { custom[next] = permissions; delete custom[currentId]; currentId = next; box.dataset.preset = next; }
        nameInput.value = next;
      });
      const box = h("div", { class: "card stack gap-8", style: "padding:14px", "data-preset": currentId },
        h("div", { class: "row between gap-8" },
          nameInput,
          h("button", { class: "icon-btn", type: "button", "aria-label": "Delete preset", onclick: () => { delete custom[currentId]; box.remove(); } }, icon("trash"))
        )
      );
      for (const category of catalog) {
        box.appendChild(h("div", { class: "tiny muted", style: "margin-top:6px", text: category.label }));
        for (const permission of category.permissions) {
          box.appendChild(h("label", { class: "checkbox-row tiny" },
            h("input", { type: "checkbox", checked: permissions.includes(permission.id), "data-permission": permission.id }),
            h("span", { text: permission.label })
          ));
        }
      }
      return box;
    };
    for (const [id, permissions] of Object.entries(custom)) grid.appendChild(rowFor(id, [...permissions]));
    const addPreset = h("button", { class: "btn btn-soft btn-sm", type: "button" }, icon("plus"), "New custom preset");
    addPreset.addEventListener("click", () => {
      let id = "new_preset"; let n = 2;
      while (custom[id]) id = `new_preset_${n++}`;
      custom[id] = [];
      grid.insertBefore(rowFor(id, []), addPreset);
    });
    grid.appendChild(addPreset);
    el.appendChild(card("", h("h3", { class: "mb-8", text: "Custom presets" }), h("p", { class: "muted small", text: "Appear in the preset list when adding administrators." }), grid));
    el.appendChild(h("div", { class: "row", style: "justify-content:flex-end" }, saveButton("Save presets", async () => {
      const next = {};
      for (const box of grid.querySelectorAll(".card[data-preset]")) {
        const permissions = [...box.querySelectorAll("input[data-permission]:checked")].map(i => i.dataset.permission).filter(p => all.includes(p));
        next[box.dataset.preset] = permissions;
      }
      await api.put("/api/admin/settings", { permissionPresets: next });
    })));
    return el;
  }

  renderTab(tab);
  return wrap;
}

/* --------------------------------------------------------------- diagnostics */
export async function renderAdminDiagnostics() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Governance",
    title: "Diagnostics",
    subtitle: "Live configuration checks for every integration. Anything not configured is reported with setup steps — never shown as working.",
    actions: h("button", { class: "btn btn-soft", type: "button", onclick: () => location.reload() }, icon("refresh"), "Re-run checks")
  }));

  const body = h("div", { class: "stack gap-16" }, h("p", { class: "muted small" }, "Running checks…"));
  wrap.appendChild(body);

  try {
    const data = await api.get("/api/admin/diagnostics");
    clear(body);
    const checks = Object.entries(data.checks || {}).map(([key, value]) => ({ key, ...value }));
    const okCount = checks.filter(c => c.ok).length;
    const optionalOff = checks.filter(c => !c.ok && c.optional).length;
    const failed = checks.filter(c => !c.ok && !c.optional).length;

    body.appendChild(h("div", { class: "stat-grid" },
      statCard("Checks run", checks.length, data.durationMs ? `${data.durationMs} ms` : ""),
      statCard("Healthy", okCount, "Reachable and configured"),
      statCard("Needs attention", failed, data.ok ? "Optional only" : "Required dependency failing"),
      statCard("Optional / not configured", optionalOff, "Reported honestly, not faked")
    ));
    body.appendChild(alertBox(data.summary || (data.ok ? "All required dependencies are reachable." : "One or more dependencies need attention."), { tone: data.ok ? "success" : "warning" }));

    const NAMES = {
      firebase: "Firebase Authentication", googleSheets: "Google Sheets", cloudflareFunction: "Cloudflare Pages Functions",
      youtubeApi: "YouTube Data API v3", firestore: "Firestore (optional)", schema: "Sheets schema", recentErrors: "Recent errors"
    };
    for (const check of checks) {
      const tone = check.ok ? "card-success" : check.optional ? "" : "card-danger";
      const parts = [];
      if (check.detail) parts.push(h("p", { class: "small muted", text: check.detail }));
      if (check.error) parts.push(h("p", { class: "small", style: "color:var(--rose)", text: check.error }));
      if (check.hint) parts.push(h("p", { class: "small", style: "color:var(--amber)", text: `Setup: ${check.hint}` }));
      const meta = {};
      for (const k of ["latencyMs", "spreadsheetId", "spreadsheetTitle", "tabCount", "missingTabs", "tabs", "region", "project", "message", "createdTabs", "addedColumns", "count", "items"]) if (check[k] !== undefined) meta[k] = check[k];
      body.appendChild(card(tone,
        h("div", { class: "panel-title" },
          h("div", { class: "row gap-8" }, icon(check.ok ? "check-circle" : check.optional ? "info" : "alert", { size: 18 }), h("h3", { text: NAMES[check.key] || check.key })),
          badge(check.ok ? "OK" : check.optional ? "Not configured (optional)" : "Failed", check.ok ? "badge-mint" : check.optional ? "badge-amber" : "badge-rose")
        ),
        ...parts,
        Object.keys(meta).length ? h("pre", { class: "code-block", style: "max-height:200px;overflow:auto;font-size:11px" }, JSON.stringify(meta, null, 2)) : null
      ));
    }
    if (data.configuration) {
      body.appendChild(card("card-flat", h("h3", { class: "mb-8", text: "Configuration flags" }), h("pre", { class: "code-block", style: "font-size:11px" }, JSON.stringify(data.configuration, null, 2))));
    }
  } catch (error) {
    clear(body);
    body.appendChild(emptyState({ title: "Diagnostics failed", message: error.message, error: true, iconName: "alert" }));
  }

  return wrap;
}

function statCard(label, value, sub = "") {
  return h("div", { class: "card stat-card" }, h("small", { text: label }), h("strong", { text: String(value) }), sub ? h("span", { class: "stat-sub", text: sub }) : null);
}

export { state, fmtDateTime };
