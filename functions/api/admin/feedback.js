import { withApi, audit } from "../../_lib/context.js";
import { can } from "../../_lib/rbac.js";
import { forbidden, notFound, badRequest } from "../../_lib/http.js";
import { cleanText, cleanMultiline, oneOf } from "../../_lib/validate.js";
import { FEEDBACK_STATUSES, FEEDBACK_CATEGORIES } from "../../_lib/resources.js";
import { publicFeedback } from "../../_lib/serialize.js";

/**
 * /api/admin/feedback
 *   GET    list/search all feedback            (feedback.view)
 *   PUT    reply / change status / assign      (feedback.reply, feedback.resolve)
 *   DELETE remove inappropriate feedback       (feedback.delete)
 */
export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"] }, async (ctx) => {
    const { repo, principal, query } = ctx;
    if (!can(principal, "feedback.view")) throw forbidden("You need the 'View feedback' permission.", "FORBIDDEN");
    const status = cleanText(query.get("status"), { max: 30 });
    const category = cleanText(query.get("category"), { max: 40 });
    const search = cleanText(query.get("search"), { max: 120 }).toLowerCase();
    let rows = await repo.all("Feedback");
    if (status) rows = rows.filter(r => String(r.Status || "New").toLowerCase() === status.toLowerCase());
    if (category) rows = rows.filter(r => String(r.Category || "").toLowerCase() === category.toLowerCase());
    if (search) rows = rows.filter(r => [r.Subject, r.Description, r.StudentName, r.StudentEmail].join(" ").toLowerCase().includes(search));
    rows.sort((a, b) => String(b.CreatedAt).localeCompare(String(a.CreatedAt)));
    return {
      items: rows.map(r => publicFeedback(r, { isAdmin: true })),
      total: rows.length,
      statuses: FEEDBACK_STATUSES,
      categories: FEEDBACK_CATEGORIES
    };
  });

export const onRequestPut = (request, env) =>
  withApi(request, env, { methods: ["PUT"] }, async (ctx) => {
    const { repo, principal, body } = ctx;
    if (!can(principal, "feedback.view")) throw forbidden("You need the 'View feedback' permission.", "FORBIDDEN");
    const id = cleanText(body.id, { max: 64 });
    const row = await repo.find("Feedback", id);
    if (!row) throw notFound("Feedback not found.");

    const patch = { ...row };
    if (body.reply !== undefined) {
      if (!can(principal, "feedback.reply")) throw forbidden("You need the 'Respond to feedback' permission.", "FORBIDDEN");
      patch.Reply = cleanMultiline(body.reply, { max: 4000 });
      if (patch.Reply && !["Resolved", "Rejected"].includes(String(row.Status))) patch.Status = "In Progress";
    }
    if (body.status !== undefined) {
      if (!can(principal, "feedback.resolve")) throw forbidden("You need the 'Resolve / reopen feedback' permission.", "FORBIDDEN");
      patch.Status = oneOf(body.status, FEEDBACK_STATUSES, "Status");
    }
    if (body.priority !== undefined) patch.Priority = oneOf(body.priority, ["Low", "Normal", "High", "Urgent"], "Priority", { fallback: row.Priority || "Normal" });
    if (body.assignedTo !== undefined) {
      if (!can(principal, "feedback.reply")) throw forbidden("You need the 'Respond to feedback' permission.", "FORBIDDEN");
      patch.AssignedTo = cleanText(body.assignedTo, { max: 120 });
    }
    if (body.internalNotes !== undefined) patch.InternalNotes = cleanMultiline(body.internalNotes, { max: 2000 });
    patch.UpdatedAt = new Date().toISOString();

    const saved = await repo.put("Feedback", patch);
    await audit(repo, principal, body.reply !== undefined ? "feedback.reply" : "feedback.status", {
      targetType: "feedback", targetId: id, detail: { status: saved.Status }, ip: ctx.ip
    });
    return { item: publicFeedback(saved, { isAdmin: true }) };
  });

export const onRequestDelete = (request, env) =>
  withApi(request, env, { methods: ["DELETE"] }, async (ctx) => {
    const { repo, principal, query } = ctx;
    if (!can(principal, "feedback.delete")) throw forbidden("You need the 'Delete inappropriate feedback' permission.", "FORBIDDEN");
    const id = cleanText(query.get("id"), { max: 64 });
    if (!id) throw badRequest("id is required.", "VALIDATION");
    const row = await repo.find("Feedback", id);
    if (!row) throw notFound("Feedback not found.");
    await repo.remove("Feedback", id);
    await audit(repo, principal, "feedback.delete", { targetType: "feedback", targetId: id, ip: ctx.ip });
    return { deleted: id };
  });
