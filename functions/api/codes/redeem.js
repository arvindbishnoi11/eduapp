import { withApi, audit } from "../../_lib/context.js";
import { badRequest, notFound } from "../../_lib/http.js";
import { cleanText, newId } from "../../_lib/validate.js";
import { LIMITS } from "../../_lib/ratelimit.js";

/**
 * POST /api/codes/redeem   { code }
 * Server-side validation of secret access codes. Codes are never listed to
 * students and a redemption is atomic from the student's point of view:
 * expired, revoked, exhausted, student-restricted or already-used one-time codes
 * are all rejected here.
 */
export const onRequestPost = (request, env) =>
  withApi(request, env, { methods: ["POST"], limit: LIMITS.redeem }, async (ctx) => {
    const { repo, principal, body } = ctx;
    const code = cleanText(body.code, { max: 24 }).toUpperCase().replace(/\s+/g, "");
    if (code.length < 4) throw badRequest("Enter the access code exactly as it was given to you.", "VALIDATION");

    const record = (await repo.all("AccessCodes")).find(r => String(r.Code || "").toUpperCase() === code);
    if (!record) {
      await audit(repo, principal, "code.redeem_failed", { targetType: "code", detail: { reason: "NOT_FOUND" }, ip: ctx.ip });
      throw notFound("That access code is not valid.");
    }
    if (String(record.Active).toLowerCase() === "false") throw badRequest("This access code has been revoked.", "CODE_REVOKED");
    if (record.ExpiresAt && new Date(record.ExpiresAt).getTime() < Date.now()) throw badRequest("This access code has expired.", "CODE_EXPIRED");
    if (record.StudentUid && record.StudentUid !== principal.uid) throw badRequest("This access code was issued to another student.", "CODE_RESTRICTED");

    const used = Number(record.UsedCount) || 0;
    const maxUses = Number(record.MaxUses) || 0;
    if (maxUses > 0 && used >= maxUses) throw badRequest("This access code has already been fully used.", "CODE_EXHAUSTED");
    if (String(record.OneTime).toLowerCase() === "true" && used >= 1) throw badRequest("This one-time code has already been used.", "CODE_EXHAUSTED");

    const already = await repo.findBy("CodeRedemptions", "CodeId", record.ID);
    if (String(record.OneTime).toLowerCase() === "true" && already.some(r => r.StudentUid === principal.uid)) {
      throw badRequest("You have already redeemed this code.", "CODE_ALREADY_USED");
    }

    let unlocked = null;
    if (record.BatchId) {
      const batch = await repo.find("Batches", record.BatchId);
      if (!batch) throw badRequest("This code points to a batch that no longer exists.", "CODE_INVALID_TARGET");
      const existingEnrolment = (await repo.findBy("Enrollments", "StudentUid", principal.uid)).find(e => e.BatchId === batch.ID);
      if (!existingEnrolment) {
        await repo.put("Enrollments", {
          ID: newId("enr"), StudentUid: principal.uid, BatchId: batch.ID,
          Source: "code", Code: record.Code, EnrolledAt: new Date().toISOString()
        });
      }
      unlocked = { type: "batch", id: batch.ID, name: batch.Name, path: `/batches/${batch.ID}` };
    } else if (record.TestId) {
      const test = await repo.find("Tests", record.TestId);
      unlocked = { type: "test", id: record.TestId, name: test?.["Test Name"] || "Test", path: `/tests/${record.TestId}` };
    } else if (record.SeriesId) {
      const series = await repo.find("Series", record.SeriesId);
      unlocked = { type: "series", id: record.SeriesId, name: series?.Title || "Series", path: `/series/${record.SeriesId}` };
    } else {
      unlocked = { type: "campaign", id: record.ID, name: record.Campaign || "Campaign", path: "/explore" };
    }

    await repo.put("CodeRedemptions", {
      ID: newId("rdm"), CodeId: record.ID, Code: record.Code, StudentUid: principal.uid,
      StudentEmail: principal.email, BatchId: record.BatchId || "", RedeemedAt: new Date().toISOString()
    });
    await repo.put("AccessCodes", { ...record, UsedCount: String(used + 1) });
    await audit(repo, principal, "code.redeem", { targetType: "code", targetId: record.ID, detail: { unlocked: unlocked.type }, ip: ctx.ip });

    return { redeemed: true, unlocked, remainingUses: maxUses > 0 ? Math.max(0, maxUses - used - 1) : null };
  });
