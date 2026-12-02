import test from "node:test";
import assert from "node:assert/strict";
import {
  ALL_PERMISSIONS, PERMISSION_CATEGORIES, PRESETS, normalizePermissions, can,
  buildPrincipal, requirePermission, visibleAdminSections, guardAdminMutation,
  canManageAdmins, isSuperAdminEmail, presetById
} from "../functions/_lib/rbac.js";

const SUPER = "arvindbishnoi@gmail.com";

test("permission catalogue is internally consistent", () => {
  const ids = PERMISSION_CATEGORIES.flatMap(c => c.permissions.map(p => p.id));
  assert.deepEqual(ids, ALL_PERMISSIONS);
  assert.equal(new Set(ids).size, ids.length, "permission ids must be unique");
  assert.ok(ALL_PERMISSIONS.length >= 30);
  for (const category of PERMISSION_CATEGORIES) {
    assert.ok(category.id && category.label);
    assert.ok(category.permissions.length > 0);
  }
});

test("every preset only references real permissions", () => {
  for (const preset of PRESETS) {
    assert.ok(preset.id && preset.label);
    for (const p of preset.permissions) assert.ok(ALL_PERMISSIONS.includes(p), `${preset.id} references unknown ${p}`);
  }
  assert.equal(presetById("content_manager").permissions.length > 0, true);
  assert.equal(presetById("nope"), null);
});

test("normalizePermissions drops unknown ids and dedupes", () => {
  assert.deepEqual(normalizePermissions(["tests.create", "tests.create", "bogus.permission", ""]), ["tests.create"]);
  assert.deepEqual(normalizePermissions(null), []);
});

test("students have no admin permissions", () => {
  const student = buildPrincipal({ uid: "u1", email: "student@example.com", displayName: "S", adminRecord: null });
  assert.equal(student.isAdmin, false);
  assert.equal(student.role, "student");
  assert.equal(can(student, "students.view"), false);
  assert.deepEqual(requirePermission(student, "students.view"), { ok: false, reason: "NOT_ADMIN" });
});

test("the configured email is always the Super Admin, server side", () => {
  assert.equal(isSuperAdminEmail(SUPER), true);
  assert.equal(isSuperAdminEmail(" " + SUPER.toUpperCase() + " "), true);
  assert.equal(isSuperAdminEmail("someone-else@gmail.com"), false);

  const superAdmin = buildPrincipal({ uid: "u2", email: SUPER, displayName: "Arvind", adminRecord: null });
  assert.equal(superAdmin.superAdmin, true);
  assert.equal(superAdmin.role, "super_admin");
  assert.equal(superAdmin.permissions.length, ALL_PERMISSIONS.length);
  for (const p of ALL_PERMISSIONS) assert.equal(can(superAdmin, p), true, p);
  assert.equal(visibleAdminSections(superAdmin).some(s => s.id === "admins"), true);
});

test("a limited admin only sees and can use granted permissions", () => {
  const admin = buildPrincipal({
    uid: "u3", email: "manager@example.com", displayName: "M",
    adminRecord: { Email: "manager@example.com", Status: "active", Permissions: JSON.stringify(["batches.create", "batches.edit"]) }
  });
  assert.equal(admin.isAdmin, true);
  assert.equal(can(admin, "batches.create"), true);
  assert.equal(can(admin, "tests.create"), false);
  const sections = visibleAdminSections(admin).map(s => s.id);
  assert.ok(sections.includes("batches"));
  assert.ok(!sections.includes("tests"));
  assert.ok(!sections.includes("admins"), "admin management is Super Admin only");
  assert.ok(!sections.includes("permissions"));
});

test("suspended admins lose every permission", () => {
  const admin = buildPrincipal({
    uid: "u4", email: "x@example.com", displayName: "X",
    adminRecord: { Email: "x@example.com", Status: "suspended", Permissions: '["batches.create"]' }
  });
  assert.equal(admin.suspended, true);
  assert.equal(can(admin, "batches.create"), false);
  assert.equal(requirePermission(admin, "batches.create").reason, "SUSPENDED");
});

test("normal admins can never modify the Super Admin account", () => {
  const admin = buildPrincipal({ uid: "u5", email: "a@example.com", adminRecord: { Email: "a@example.com", Status: "active", Permissions: "ALL" } });
  assert.equal(canManageAdmins(admin), false);
  assert.equal(guardAdminMutation(admin, SUPER, "suspend").ok, false);
  assert.equal(guardAdminMutation(admin, SUPER, "remove").reason, "SUPER_ADMIN_ONLY", "a normal admin cannot even target the Super Admin");
  assert.equal(guardAdminMutation(admin, "other@example.com", "suspend").ok, false, "not a super admin at all");

  const superAdmin = buildPrincipal({ uid: "u6", email: SUPER, adminRecord: null });
  assert.equal(canManageAdmins(superAdmin), true);
  assert.equal(guardAdminMutation(superAdmin, "other@example.com", "suspend").ok, true);
  assert.equal(guardAdminMutation(superAdmin, SUPER, "remove").ok, false, "the Super Admin cannot be removed, even by himself");
  assert.equal(guardAdminMutation(superAdmin, SUPER, "suspend").ok, false);
});
