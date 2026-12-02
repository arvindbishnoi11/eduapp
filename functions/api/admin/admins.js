import { withApi, audit } from "../../_lib/context.js";
import { badRequest, notFound, forbidden } from "../../_lib/http.js";
import { canManageAdmins, guardAdminMutation, normalizePermissions, ALL_PERMISSIONS, PRESETS, PERMISSION_CATEGORIES, presetById } from "../../_lib/rbac.js";
import { cleanText, requireEmail, optionalText, requireText, newId } from "../../_lib/validate.js";
import { LIMITS } from "../../_lib/ratelimit.js";

/**
 * /api/admin/admins — Super Admin only.
 *   GET    list admins (+ permission catalogue and presets for the UI)
 *   POST   create an admin
 *   PUT    update name/notes/permissions or suspend/reactivate
 *   DELETE remove admin access
 *
 * The Super Admin account itself can never be suspended, demoted or removed,
 * and admin privileges can never be self-assigned through signup.
 */
export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"] }, async ({ repo, principal }) => {
    if (!canManageAdmins(principal)) throw forbidden("Only the Super Admin can manage administrators.", "SUPER_ADMIN_ONLY");
    const rows = await repo.all("Admins");
    const customPresets = await repo.getSettingJson("permissionPresets", {});
    return {
      customPresets,
      presets: [...PRESETS, ...Object.entries(customPresets).map(([id, permissions]) => ({ id, label: id.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()), permissions, custom: true }))],
      admins: rows.map(r => ({
        id: r.ID, email: r.Email, name: r.Name, role: r.Role || "admin", status: r.Status || "active",
        permissions: parsePermissions(r.Permissions), notes: r.Notes || "", createdBy: r.CreatedBy || "",
        createdAt: r.CreatedAt || "", lastLoginAt: r.LastLoginAt || ""
      })),
      catalog: PERMISSION_CATEGORIES,
      allPermissions: ALL_PERMISSIONS,
      superAdminEmail: principal.email
    };
  });

export const onRequestPost = (request, env) =>
  withApi(request, env, { methods: ["POST"], limit: LIMITS.write }, async (ctx) => {
    const { repo, principal, body } = ctx;
    if (!canManageAdmins(principal)) throw forbidden("Only the Super Admin can create administrators.", "SUPER_ADMIN_ONLY");
    const email = requireEmail(body.email, "Admin email");
    const guard = guardAdminMutation(principal, email, "create");
    if (guard.reason === "SUPER_ADMIN_PROTECTED" && email === principal.email) {
      throw badRequest("That account is already the permanent Super Admin.", "SUPER_ADMIN_EXISTS");
    }
    const existing = (await repo.all("Admins")).find(a => String(a.Email || "").toLowerCase() === email);
    if (existing) throw badRequest("That email already has admin access.", "ADMIN_EXISTS");

    const permissions = await resolvePermissions(repo, body);
    const record = await repo.put("Admins", {
      ID: newId("adm"),
      Email: email,
      Name: optionalText(body.name, "Name", { max: 80, fallback: email.split("@")[0] }),
      Role: optionalText(body.role, "Role", { max: 40, fallback: "admin" }),
      Status: "active",
      Permissions: JSON.stringify(permissions),
      Notes: cleanText(body.notes, { max: 500 }),
      CreatedBy: principal.email,
      CreatedAt: new Date().toISOString(),
      LastLoginAt: ""
    });
    await audit(repo, principal, "admin.create", { targetType: "admin", targetId: record.ID, detail: { email, permissions }, ip: ctx.ip });
    return { admin: toAdmin(record), created: true };
  });

export const onRequestPut = (request, env) =>
  withApi(request, env, { methods: ["PUT"], limit: LIMITS.write }, async (ctx) => {
    const { repo, principal, body } = ctx;
    if (!canManageAdmins(principal)) throw forbidden("Only the Super Admin can modify administrators.", "SUPER_ADMIN_ONLY");
    const id = cleanText(body.id, { max: 64 });
    const record = id ? await repo.find("Admins", id) : null;
    if (!record) throw notFound("Admin not found.");

    const action = cleanText(body.action, { max: 20 }) || "update";
    const guard = guardAdminMutation(principal, record.Email, action === "suspend" ? "suspend" : action === "remove" ? "remove" : action === "reactivate" ? "reactivate" : "update");
    if (!guard.ok) throw forbidden("The Super Admin account is protected and cannot be modified this way.", guard.reason);

    const patch = { ...record };
    if (body.name !== undefined) patch.Name = requireText(body.name, "Name", { min: 2, max: 80 });
    if (body.notes !== undefined) patch.Notes = cleanText(body.notes, { max: 500 });
    if (body.role !== undefined) patch.Role = optionalText(body.role, "Role", { max: 40, fallback: "admin" });

    if (action === "suspend") patch.Status = "suspended";
    if (action === "reactivate") patch.Status = "active";

    if (body.permissions !== undefined || body.preset !== undefined) {
      patch.Permissions = JSON.stringify(await resolvePermissions(repo, { ...body, permissions: body.permissions ?? (body.preset === "custom" ? parsePermissions(record.Permissions) : undefined) }));
    }
    if (body.grant) {
      const current = new Set(parsePermissions(record.Permissions));
      for (const p of normalizePermissions([].concat(body.grant))) current.add(p);
      patch.Permissions = JSON.stringify([...current]);
    }
    if (body.revoke) {
      const current = new Set(parsePermissions(record.Permissions));
      for (const p of normalizePermissions([].concat(body.revoke))) current.delete(p);
      patch.Permissions = JSON.stringify([...current]);
    }
    patch.UpdatedAt = new Date().toISOString();

    const saved = await repo.put("Admins", patch);
    const auditAction = action === "suspend" ? "admin.suspend" : action === "reactivate" ? "admin.reactivate"
      : body.grant ? "admin.permissions_grant" : body.revoke ? "admin.permissions_revoke" : "admin.update";
    await audit(repo, principal, auditAction, { targetType: "admin", targetId: saved.ID, detail: { email: saved.Email, status: saved.Status, permissions: parsePermissions(saved.Permissions).length }, ip: ctx.ip });
    return { admin: toAdmin(saved), updated: true };
  });

export const onRequestDelete = (request, env) =>
  withApi(request, env, { methods: ["DELETE"], limit: LIMITS.write }, async (ctx) => {
    const { repo, principal, query, body } = ctx;
    if (!canManageAdmins(principal)) throw forbidden("Only the Super Admin can remove administrators.", "SUPER_ADMIN_ONLY");
    const id = cleanText(query.get("id") || body?.id, { max: 64 });
    const record = await repo.find("Admins", id);
    if (!record) throw notFound("Admin not found.");
    const guard = guardAdminMutation(principal, record.Email, "remove");
    if (!guard.ok) throw forbidden("The Super Admin account can never be removed.", guard.reason);
    await repo.remove("Admins", id);
    await audit(repo, principal, "admin.remove", { targetType: "admin", targetId: id, detail: { email: record.Email }, ip: ctx.ip });
    return { removed: id };
  });

function toAdmin(r) {
  return {
    id: r.ID, email: r.Email, name: r.Name, role: r.Role || "admin", status: r.Status || "active",
    permissions: parsePermissions(r.Permissions), notes: r.Notes || "", createdBy: r.CreatedBy || "",
    createdAt: r.CreatedAt || "", lastLoginAt: r.LastLoginAt || ""
  };
}

function parsePermissions(raw) {
  if (Array.isArray(raw)) return normalizePermissions(raw);
  if (!raw) return [];
  if (String(raw).toUpperCase() === "ALL") return [...ALL_PERMISSIONS];
  try { return normalizePermissions(JSON.parse(raw)); }
  catch { return normalizePermissions(String(raw).split(",")); }
}

async function resolvePermissions(repo, body) {
  const presetId = cleanText(body.preset, { max: 40 });
  const custom = presetId ? (await repo.getSettingJson("permissionPresets", {}))[presetId] : null;
  const preset = Array.isArray(custom) ? { id: presetId, permissions: custom } : presetById(presetId);
  if (preset && preset.id !== "custom") return normalizePermissions(preset.permissions);
  if (Array.isArray(body.permissions)) return normalizePermissions(body.permissions);
  if (preset?.id === "custom") return normalizePermissions(body.permissions || []);
  return [];
}

export { requireEmail, presetById };
