import { withApi } from "../../_lib/context.js";
import { cleanText } from "../../_lib/validate.js";
import { newId } from "../../_lib/validate.js";
import { badRequest } from "../../_lib/http.js";

/**
 * POST /api/notifications/read
 *   { ids: [...] }            mark specific notifications read
 *   { all: true }             mark everything read
 *   { id, unread: true }      mark one as unread again
 * DELETE /api/notifications/read { id }  dismiss one
 */
const handle = (request, env) =>
  withApi(request, env, { methods: ["POST", "DELETE"] }, async ({ method, repo, principal, body }) => {
    const now = new Date().toISOString();
    if (method === "DELETE") {
      const id = cleanText(body.id, { max: 64 });
      if (!id) throw badRequest("id is required.", "VALIDATION");
      const existing = (await repo.findBy("NotificationReads", "StudentUid", principal.uid)).find(r => r.NotificationId === id);
      if (existing) await repo.remove("NotificationReads", existing.ID);
      await repo.put("NotificationDismiss", {
        ID: newId("ds"), NotificationId: id, StudentUid: principal.uid, At: now
      }).catch(() => {});
      return { dismissed: id };
    }

    const mine = await repo.findBy("NotificationReads", "StudentUid", principal.uid);
    const readSet = new Set(mine.map(r => r.NotificationId));

    if (body.all) {
      const notifications = await repo.all("Notifications");
      let count = 0;
      for (const n of notifications) {
        if (readSet.has(n.ID)) continue;
        await repo.put("NotificationReads", { ID: newId("nr"), NotificationId: n.ID, StudentUid: principal.uid, ReadAt: now });
        count++;
      }
      return { marked: count };
    }

    if (body.id && body.unread) {
      const row = mine.find(r => r.NotificationId === body.id);
      if (row) await repo.remove("NotificationReads", row.ID);
      return { unread: body.id };
    }

    const ids = Array.isArray(body.ids) ? body.ids.map(i => cleanText(i, { max: 64 })).filter(Boolean) : [];
    if (!ids.length) throw badRequest("Provide notification ids.", "VALIDATION");
    let marked = 0;
    for (const id of ids) {
      if (readSet.has(id)) continue;
      await repo.put("NotificationReads", { ID: newId("nr"), NotificationId: id, StudentUid: principal.uid, ReadAt: now });
      marked++;
    }
    return { marked };
  });

export const onRequestPost = handle;
export const onRequestDelete = handle;
