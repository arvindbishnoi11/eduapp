import { withApi } from "../../_lib/context.js";
import { can } from "../../_lib/rbac.js";
import { forbidden } from "../../_lib/http.js";
import { queryAudit } from "../../_lib/audit.js";
import { cleanText, toNumber } from "../../_lib/validate.js";

/** GET /api/admin/audit?action=&actor=&search=&limit=&offset= */
export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"] }, async (ctx) => {
    const { repo, principal, query } = ctx;
    const allowed = principal.superAdmin || can(principal, "students.view") || can(principal, "analytics.view");
    if (!allowed) throw forbidden("You do not have permission to view audit logs.", "FORBIDDEN");
    const result = await queryAudit(repo, {
      limit: Math.min(200, toNumber(query.get("limit"), "limit", { min: 1, max: 200, integer: true, fallback: 50, required: false })),
      offset: Math.max(0, toNumber(query.get("offset"), "offset", { min: 0, max: 100000, integer: true, fallback: 0, required: false })),
      action: cleanText(query.get("action"), { max: 40 }),
      actor: cleanText(query.get("actor"), { max: 120 }),
      search: cleanText(query.get("search"), { max: 120 })
    });
    const actions = [...new Set((await repo.all("AuditLogs")).map(l => l.Action))].sort();
    return { ...result, actions };
  });
