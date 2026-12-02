/**
 * Audit logging for administrative actions.
 * Logs are append-only from the API's point of view: no route exposes a way to
 * edit or delete them (the Super Admin can only read them).
 */
import { newId, cleanText } from "./validate.js";

const AUDITABLE_ACTIONS = new Set([
  "admin.create", "admin.update", "admin.suspend", "admin.reactivate", "admin.remove",
  "admin.permissions_grant", "admin.permissions_revoke", "admin.login",
  "student.update", "student.suspend", "student.reactivate",
  "batch.create", "batch.update", "batch.delete", "batch.publish", "batch.unpublish",
  "series.create", "series.update", "series.delete",
  "lecture.create", "lecture.update", "lecture.delete", "lecture.publish", "lecture.reorder",
  "youtube.import", "youtube.import_failed",
  "test.create", "test.update", "test.delete", "test.publish", "test.schedule",
  "question.create", "question.update", "question.delete", "question.import",
  "result.release", "result.update",
  "banner.create", "banner.update", "banner.delete",
  "notification.create", "notification.send", "notification.schedule",
  "feedback.reply", "feedback.status", "feedback.assign", "feedback.delete",
  "code.generate", "code.revoke", "code.redeem", "code.redeem_failed",
  "settings.update", "homepage.update",
  "xp.award", "xp.rejected", "xp.adjust"
]);

export function isAuditable(action) { return AUDITABLE_ACTIONS.has(action); }

/**
 * Append an audit entry. Never throws — a failed audit write must not break the
 * action it describes, but the failure is logged server-side.
 */
export async function audit(repo, principal, action, { targetType = "", targetId = "", detail = "", ip = "" } = {}) {
  if (!repo || !principal) return;
  if (!isAuditable(action)) return;
  try {
    await repo.put("AuditLogs", {
      ID: newId("log"),
      At: new Date().toISOString(),
      ActorUid: principal.uid || "",
      ActorEmail: principal.email || "",
      Action: action,
      TargetType: cleanText(targetType, { max: 60 }),
      TargetId: cleanText(targetId, { max: 80 }),
      Detail: cleanText(typeof detail === "object" ? JSON.stringify(detail) : detail, { max: 900 }),
      IP: cleanText(ip, { max: 40 })
    });
  } catch (e) {
    console.error("Audit write failed", { action, message: e.message });
  }
}

/** Recent audit entries, newest first, with simple filtering + pagination. */
export async function queryAudit(repo, { limit = 50, offset = 0, action = "", actor = "", search = "" } = {}) {
  const rows = await repo.all("AuditLogs");
  const needle = String(search || "").toLowerCase();
  const filtered = rows
    .filter(r => (!action || r.Action === action) && (!actor || (r.ActorEmail || "").toLowerCase() === String(actor).toLowerCase()))
    .filter(r => !needle || [r.Action, r.ActorEmail, r.TargetId, r.Detail].join(" ").toLowerCase().includes(needle))
    .sort((a, b) => String(b.At).localeCompare(String(a.At)));
  return { total: filtered.length, rows: filtered.slice(offset, offset + limit) };
}
