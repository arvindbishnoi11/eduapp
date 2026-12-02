import { withApi } from "../../../_lib/context.js";
import { resourceFor, handleUpdate, handleDelete, deleteStudentOwned, buildAccess, studentCanSeeBatch } from "../../../_lib/resources.js";
import { publicAttempt } from "../../../_lib/serialize.js";
import { can } from "../../../_lib/rbac.js";
import { notFound, forbidden } from "../../../_lib/http.js";

/** /api/content/:resource/:id — read one, update, delete. */
export const onRequestGet = (context) => withApi(context, { methods: ["GET"] }, async (c) => {
  const def = resourceFor(c.params.resource);
  if (!def) throw notFound("Unknown resource.");
  const row = await c.repo.find(def.tab, c.params.id);
  if (!row) throw notFound("Record not found.");
  assertCanReadOne(c.params.resource, row, c.principal);
  const access = await buildAccess(c.repo, c.principal);
  await assertVisibleToStudent(c.params.resource, row, access, c.repo);
  // A student sees their own per-question review only once the result is released;
  // admins with results permission always see it.
  if (c.params.resource === "attempts") {
    const released = String(row.Released || "true").toLowerCase() !== "false";
    const item = publicAttempt(row, { includeDetail: released || can(c.principal, "tests.results") });
    if (!released) { item.detail = null; item.answers = null; }
    return { item, id: row.ID };
  }
  return { item: def.serialize ? def.serialize(row, access) : row, id: row.ID };
});

/**
 * Ownership checks for single-record reads. Without these, guessing an id would
 * expose another student's attempt or feedback thread.
 */
function assertCanReadOne(resource, row, principal) {
  const owner = row.StudentUid || "";
  const mine = owner === principal.uid;
  switch (resource) {
    case "attempts":
      if (!mine && !can(principal, "tests.results")) throw notFound("Record not found.");
      return;
    case "feedback":
      if (!mine && !can(principal, "feedback.view")) throw notFound("Record not found.");
      return;
    case "questions":
    case "codes":
      if (!can(principal, resource === "codes" ? "codes.usage" : "questions.manage")) throw notFound("Record not found.");
      return;
    case "notes":
    case "bookmarks":
      if (!mine) throw notFound("Record not found.");
      return;
    default:
      return;
  }
}

/**
 * Single-record visibility for students mirrors the list filters: drafts and
 * archived content, secret batches without enrolment and code-locked tests
 * without a redemption are "not found", never "forbidden" (no existence leak).
 */
async function assertVisibleToStudent(resource, row, access, repo) {
  if (access.isAdmin) return;
  const status = String(row.Status || "").toLowerCase();
  switch (resource) {
    case "batches":
      if (!studentCanSeeBatch(row, access)) throw notFound("Record not found.");
      return;
    case "series":
    case "lectures": {
      if (status !== "published") throw notFound("Record not found.");
      const series = resource === "series" ? row : (row.SeriesId ? await repo.find("Series", row.SeriesId) : null);
      const batchId = row.BatchId || series?.BatchId || "";
      if (batchId) {
        const batch = await repo.find("Batches", batchId);
        if (!studentCanSeeBatch(batch, access)) throw notFound("Record not found.");
      }
      const exam = String(series?.Exam || row.Exam || "").toLowerCase();
      const klass = String(series?.Class || row.Class || "").toLowerCase();
      if (exam && access.profile.exam && !exam.includes(String(access.profile.exam).toLowerCase())) throw notFound("Record not found.");
      if (klass && access.profile.level && klass !== String(access.profile.level).toLowerCase()) throw notFound("Record not found.");
      return;
    }
    case "tests":
      if (status !== "published" || (row["Access Code"] && !access.redeemedTest(row.ID))) throw notFound("Record not found.");
      return;
    case "notifications":
    case "questions":
    case "codes":
      throw notFound("Record not found.");
    default:
      return;
  }
}

export const onRequestPut = (context) => withApi(context, { methods: ["PUT"] }, async c => {
  const def = resourceFor(c.params.resource);
  if (!def) throw notFound("Unknown resource.");
  if (c.params.resource === "attempts") throw forbidden("Attempts cannot be edited.", "FORBIDDEN");
  return handleUpdate(c, c.params.resource, c.params.id);
});

export const onRequestDelete = (context) => withApi(context, { methods: ["DELETE"] }, async c => {
  const def = resourceFor(c.params.resource);
  if (!def) throw notFound("Unknown resource.");
  return def.studentOwned
    ? deleteStudentOwned(c, c.params.resource, c.params.id)
    : handleDelete(c, c.params.resource, c.params.id);
});
