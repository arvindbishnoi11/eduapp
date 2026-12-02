/**
 * Role-Based Access Control. Pure logic — used by every protected route.
 *
 * Security model:
 *  - The Super Admin is a *server-side constant* (SUPER_ADMIN_EMAIL), never a
 *    client claim and never assignable through signup or the admin API.
 *  - Admin rows are stored server-side and resolved on each request.
 *  - Permissions are the single source of truth for both API checks and UI.
 */
import { SUPER_ADMIN_EMAIL } from "./env.js";

export const PERMISSION_CATEGORIES = [
  {
    id: "students", label: "Student Management",
    permissions: [
      { id: "students.view", label: "View students" },
      { id: "students.search", label: "Search students" },
      { id: "students.edit", label: "Edit student profile" },
      { id: "students.suspend", label: "Suspend / reactivate students" },
      { id: "students.progress", label: "View student progress" },
      { id: "students.results", label: "View student results" }
    ]
  },
  {
    id: "batches", label: "Batch Management",
    permissions: [
      { id: "batches.create", label: "Create batches" },
      { id: "batches.edit", label: "Edit batches" },
      { id: "batches.delete", label: "Delete batches" },
      { id: "batches.publish", label: "Publish batches" },
      { id: "batches.enroll", label: "Manage batch students" },
      { id: "batches.secret", label: "Manage secret batches" }
    ]
  },
  {
    id: "lectures", label: "Lecture Management",
    permissions: [
      { id: "lectures.create", label: "Add lectures" },
      { id: "lectures.edit", label: "Edit lectures" },
      { id: "lectures.delete", label: "Delete lectures" },
      { id: "series.manage", label: "Organise lecture series" },
      { id: "lectures.youtube", label: "YouTube import" },
      { id: "lectures.publish", label: "Publish lectures" }
    ]
  },
  {
    id: "tests", label: "Test Management",
    permissions: [
      { id: "tests.create", label: "Create tests" },
      { id: "tests.edit", label: "Edit tests" },
      { id: "tests.delete", label: "Delete tests" },
      { id: "tests.publish", label: "Publish tests" },
      { id: "tests.schedule", label: "Schedule tests" },
      { id: "tests.attempts", label: "View test attempts" },
      { id: "tests.results", label: "Manage results" },
      { id: "questions.manage", label: "Question bank" }
    ]
  },
  {
    id: "banners", label: "Banner Management",
    permissions: [
      { id: "banners.create", label: "Create banners" },
      { id: "banners.edit", label: "Edit banners" },
      { id: "banners.delete", label: "Delete banners" },
      { id: "banners.place", label: "Manage placements" }
    ]
  },
  {
    id: "notifications", label: "Notifications",
    permissions: [
      { id: "notifications.create", label: "Create notifications" },
      { id: "notifications.send", label: "Send notifications" },
      { id: "notifications.schedule", label: "Schedule notifications" },
      { id: "notifications.target", label: "Targeted notifications" }
    ]
  },
  {
    id: "feedback", label: "Feedback",
    permissions: [
      { id: "feedback.view", label: "View feedback" },
      { id: "feedback.reply", label: "Respond to feedback" },
      { id: "feedback.resolve", label: "Resolve / reopen feedback" },
      { id: "feedback.delete", label: "Delete inappropriate feedback" }
    ]
  },
  {
    id: "codes", label: "Access Codes",
    permissions: [
      { id: "codes.generate", label: "Generate codes" },
      { id: "codes.revoke", label: "Revoke codes" },
      { id: "codes.usage", label: "View code usage" },
      { id: "codes.expiry", label: "Manage code expiry" }
    ]
  },
  {
    id: "analytics", label: "Analytics",
    permissions: [
      { id: "analytics.view", label: "View platform analytics" },
      { id: "analytics.activity", label: "View student activity" },
      { id: "analytics.tests", label: "View test statistics" }
    ]
  }
];

export const ALL_PERMISSIONS = PERMISSION_CATEGORIES.flatMap(c => c.permissions.map(p => p.id));
const PERMISSION_LABELS = new Map(PERMISSION_CATEGORIES.flatMap(c => c.permissions.map(p => [p.id, p.label])));

export function permissionLabel(id) { return PERMISSION_LABELS.get(id) || id; }

/** Permission presets selectable when creating an admin. */
export const PRESETS = [
  { id: "content_manager", label: "Content Manager", permissions: ["lectures.create", "lectures.edit", "lectures.delete", "series.manage", "lectures.youtube", "lectures.publish", "banners.create", "banners.edit", "banners.delete", "banners.place"] },
  { id: "test_manager", label: "Test Manager", permissions: ["tests.create", "tests.edit", "tests.delete", "tests.publish", "tests.schedule", "tests.attempts", "tests.results", "questions.manage"] },
  { id: "student_support", label: "Student Support", permissions: ["students.view", "students.search", "students.progress", "students.results", "feedback.view", "feedback.reply", "feedback.resolve", "notifications.create", "notifications.send"] },
  { id: "batch_manager", label: "Batch Manager", permissions: ["batches.create", "batches.edit", "batches.delete", "batches.publish", "batches.enroll", "batches.secret", "codes.generate", "codes.revoke", "codes.usage", "codes.expiry", "students.view"] },
  { id: "notification_manager", label: "Notification Manager", permissions: ["notifications.create", "notifications.send", "notifications.schedule", "notifications.target", "banners.create", "banners.edit", "banners.place"] },
  { id: "analytics_viewer", label: "Analytics Viewer", permissions: ["analytics.view", "analytics.activity", "analytics.tests", "students.view"] },
  { id: "custom", label: "Custom Role", permissions: [] }
];

export function presetById(id) { return PRESETS.find(p => p.id === id) || null; }

/** Normalise + dedupe a permission list, dropping unknown ids. */
export function normalizePermissions(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const id = String(raw || "").trim();
    if (ALL_PERMISSIONS.includes(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

export function isSuperAdminEmail(email) {
  return String(email || "").trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
}

/** Build the effective principal for a request. */
export function buildPrincipal({ uid, email, displayName, adminRecord }) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const superAdmin = isSuperAdminEmail(normalizedEmail);
  const status = superAdmin ? "active" : String(adminRecord?.Status || "active").toLowerCase();
  const permissions = superAdmin ? [...ALL_PERMISSIONS] : normalizePermissions(parsePermissions(adminRecord?.Permissions));
  return {
    uid,
    email: normalizedEmail,
    displayName: displayName || adminRecord?.Name || normalizedEmail.split("@")[0] || "User",
    role: superAdmin ? "super_admin" : (adminRecord ? String(adminRecord.Role || "admin") : "student"),
    isAdmin: superAdmin || Boolean(adminRecord),
    superAdmin,
    suspended: status === "suspended",
    permissions,
    permissionSet: new Set(permissions)
  };
}

function parsePermissions(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : String(raw).split(",").map(s => s.trim()).filter(Boolean);
  } catch {
    return String(raw).split(",").map(s => s.trim()).filter(Boolean);
  }
}

export function can(principal, permission) {
  if (!principal || !principal.isAdmin) return false;
  if (principal.suspended) return false;
  if (principal.superAdmin) return true;
  return principal.permissionSet.has(permission);
}

export function requirePermission(principal, permission) {
  if (!principal || !principal.isAdmin) return { ok: false, reason: "NOT_ADMIN" };
  if (principal.suspended) return { ok: false, reason: "SUSPENDED" };
  if (!can(principal, permission)) return { ok: false, reason: "MISSING_PERMISSION", permission };
  return { ok: true };
}

/** Admin navigation sections a principal is allowed to see. */
export function visibleAdminSections(principal) {
  const sections = [];
  const add = (id, label, permission, icon) => {
    if (!permission || can(principal, permission)) sections.push({ id, label, permission: permission || null, icon });
  };
  add("overview", "Admin Overview", "analytics.view", "grid");
  add("students", "Students", "students.view", "users");
  add("batches", "Batches", "batches.create", "layers");
  add("series", "Lecture Series", "series.manage", "book");
  add("lectures", "Lectures", "lectures.create", "play");
  add("youtube", "YouTube Import", "lectures.youtube", "import");
  add("tests", "Tests", "tests.create", "clipboard");
  add("questions", "Question Bank", "questions.manage", "list");
  add("results", "Results", "tests.results", "trophy");
  add("banners", "Banners", "banners.create", "image");
  add("notifications", "Notifications", "notifications.create", "bell");
  add("feedback", "Feedback", "feedback.view", "message");
  add("codes", "Access Codes", "codes.generate", "key");
  add("analytics", "Analytics", "analytics.view", "chart");
  if (principal?.superAdmin) {
    add("admins", "Admin Management", null, "shield");
    add("permissions", "Permissions", null, "lock");
  }
  add("audit", "Audit Logs", principal?.superAdmin ? null : "students.view", "history");
  add("settings", "Settings", principal?.superAdmin ? null : "analytics.view", "settings");
  add("diagnostics", "System Diagnostics", null, "activity");
  return sections;
}

/**
 * Guards every mutation of an admin account.
 *  - Only the Super Admin may create/edit/suspend/remove admins.
 *  - Nobody (including the Super Admin) may delete, suspend or demote the
 *    Super Admin account itself.
 */
export function canManageAdmins(principal) {
  return Boolean(principal?.superAdmin) && !principal.suspended;
}

export function guardAdminMutation(principal, targetEmail, action) {
  if (!canManageAdmins(principal)) return { ok: false, reason: "SUPER_ADMIN_ONLY" };
  const target = String(targetEmail || "").trim().toLowerCase();
  if (!target) return { ok: false, reason: "TARGET_REQUIRED" };
  if (isSuperAdminEmail(target)) {
    if (["suspend", "remove", "demote", "revoke_all"].includes(action)) {
      return { ok: false, reason: "SUPER_ADMIN_PROTECTED" };
    }
    return { ok: false, reason: "SUPER_ADMIN_PROTECTED", allowed: ["view"] };
  }
  return { ok: true };
}
