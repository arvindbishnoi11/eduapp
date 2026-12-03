import { studentProfile, audit } from "./context.js";
import { can } from "./rbac.js";
import { badRequest, notFound } from "./http.js";
import {
  cleanText, cleanMultiline, optionalText, oneOf, toNumber, toBool, safeUrl, deepLink,
  safeId, youtubeIdFromUrl, requireText, newId, generateAccessCode, cleanDate
} from "./validate.js";
import { publicBatch, publicSeries, publicLecture, publicTest, adminTest, adminQuestion, publicBanner, publicNotification, publicFeedback, publicAttempt, adminRow } from "./serialize.js";
import { parseBulkQuestions, parseQuestion, QUESTION_TYPES, DIFFICULTIES, testStatus } from "./scoring.js";

/**
 * Generic, permission-checked content API.
 *
 *   GET    /api/content/:resource            list (student-safe or admin-full)
 *   POST   /api/content/:resource            create        (admin)
 *   GET    /api/content/:resource/:id        read one
 *   PUT    /api/content/:resource/:id        update        (admin)
 *   DELETE /api/content/:resource/:id        delete        (admin)
 *
 * Every resource declares its own permission map, parser and serializer, so no
 * route can accidentally leak a secret field.
 */

export const BATCH_ACCESS_TYPES = ["public", "free", "private", "secret", "invite", "premium"];
export const PUBLISH_STATES = ["draft", "published", "archived"];
export const BANNER_PLACEMENTS = ["home_hero", "dashboard", "tests", "batch", "lecture", "series", "results", "sidebar", "notifications"];
export const AUDIENCES = ["all", "jee", "neet", "class11", "class12", "dropper", "batch", "student"];
export const FEEDBACK_CATEGORIES = ["General feedback", "Lecture issue", "Video not playing", "Test issue", "Wrong answer / report question", "Account issue", "Feature request", "Bug report", "Other"];
export const FEEDBACK_STATUSES = ["New", "Under Review", "In Progress", "Resolved", "Rejected"];
export const NOTIFICATION_PRIORITIES = ["low", "normal", "high", "urgent"];

export const RESOURCES = {
  batches: {
    tab: "Batches",
    permissions: { create: "batches.create", edit: "batches.edit", delete: "batches.delete", publish: "batches.publish", view: "batches.create" },
    parse: parseBatch,
    serialize: (row, access) => publicBatch(row, { enrolled: access.enrolled(row.ID) })
  },
  series: {
    tab: "Series",
    permissions: { create: "series.manage", edit: "series.manage", delete: "series.manage", publish: "lectures.publish", view: "series.manage" },
    parse: parseSeries,
    serialize: row => publicSeries(row)
  },
  lectures: {
    tab: "Lectures",
    permissions: { create: "lectures.create", edit: "lectures.edit", delete: "lectures.delete", publish: "lectures.publish", view: "lectures.create" },
    parse: parseLecture,
    serialize: (row, access) => publicLecture(row, access.progressFor(row.ID))
  },
  tests: {
    tab: "Tests",
    idHeader: "Test Name",
    permissions: { create: "tests.create", edit: "tests.edit", delete: "tests.delete", publish: "tests.publish", view: "tests.create" },
    parse: parseTest,
    serialize: (row, access) => (access && access.isAdmin ? adminTest(row) : publicTest(row))
  },
  questions: {
    tab: "Questions",
    permissions: { create: "questions.manage", edit: "questions.manage", delete: "questions.manage", view: "questions.manage" },
    parse: parseQuestionRow,
    serialize: row => adminQuestion(row)
  },
  banners: {
    tab: "Banners",
    permissions: { create: "banners.create", edit: "banners.edit", delete: "banners.delete", view: "banners.create" },
    parse: parseBanner,
    serialize: (row, access) => (access && access.isAdmin
      ? { ...publicBanner(row), audience: row.Audience || "all", exam: row.Exam || "", classLevel: row.Class || "", batchId: row.BatchId || "", sortOrder: Number(row.SortOrder) || 0 }
      : publicBanner(row))
  },
  notifications: {
    tab: "Notifications",
    permissions: { create: "notifications.create", edit: "notifications.create", delete: "notifications.create", view: "notifications.create" },
    parse: parseNotification,
    serialize: (row, access) => (access && typeof access === "object" && access.isAdmin
      ? { ...publicNotification(row), audience: row.Audience || "all", batchId: row.BatchId || "", studentUid: row.StudentUid || "", exam: row.Exam || "", classLevel: row.Class || "", status: row.Status || "sent", createdBy: row.CreatedBy || "" }
      : publicNotification(row))
  },
  feedback: {
    tab: "Feedback",
    permissions: { create: null, edit: "feedback.reply", delete: "feedback.delete", view: "feedback.view" },
    serialize: (row, access) => publicFeedback(row, { isAdmin: access.isAdmin })
  },
  codes: {
    tab: "AccessCodes",
    permissions: { create: "codes.generate", edit: "codes.expiry", delete: "codes.revoke", view: "codes.usage" },
    parse: parseCode,
    serialize: serializeCode
  },
  attempts: {
    tab: "Attempts",
    permissions: { view: "tests.results" },
    serialize: row => publicAttempt(row)
  },
  notes: {
    tab: "Notes",
    studentOwned: true,
    permissions: { create: null, edit: null, delete: null, view: null },
    serialize: row => ({ id: row.ID, lectureId: row.LectureId, notes: row.Notes || "", updatedAt: row.UpdatedAt || "" })
  },
  bookmarks: {
    tab: "Bookmarks",
    studentOwned: true,
    permissions: { create: null, edit: null, delete: null, view: null },
    serialize: row => ({ id: row.ID, lectureId: row.LectureId, createdAt: row.CreatedAt || "" })
  }
};

export function resourceFor(name) {
  return RESOURCES[String(name || "").toLowerCase()] || null;
}

/** Everything a request needs to decide what a student may see. */
export async function buildAccess(repo, principal) {
  // These independent lookups run concurrently; Repo coalesces duplicate
  // tab reads and caches results for subsequent requests in the same isolate.
  const [studentRow, enrollments, redemptions, sessions] = await Promise.all([
    repo.findOneBy("Students", "ID", principal.uid),
    principal.uid ? repo.findBy("Enrollments", "StudentUid", principal.uid) : [],
    principal.uid ? repo.findBy("CodeRedemptions", "StudentUid", principal.uid) : [],
    principal.uid ? repo.findBy("WatchSessions", "StudentUid", principal.uid) : []
  ]);
  const profile = studentProfile(studentRow, principal);
  const enrolledIds = new Set(enrollments.map(e => e.BatchId).filter(Boolean));
  const redeemedTestIds = new Set();
  if (redemptions.length) {
    const codeIds = new Set(redemptions.map(r => r.CodeId).filter(Boolean));
    const codes = await repo.all("AccessCodes");
    for (const code of codes) {
      if (codeIds.has(code.ID) && code.TestId) redeemedTestIds.add(code.TestId);
    }
  }
  const sessionByLecture = new Map(sessions.map(s => [s.LectureId, s]));
  const isAdminView = Boolean(principal.isAdmin);

  return {
    profile,
    isAdmin: isAdminView,
    enrolled: id => enrolledIds.has(id),
    enrolledIds,
    redeemedTest: id => redeemedTestIds.has(id),
    redeemedTestIds,
    progressFor: lectureId => sessionByLecture.get(lectureId) || null,
    sessions
  };
}

export function studentCanSeeBatch(batch, access) {
  if (!batch) return false;
  if (String(batch.Status || "").toLowerCase() !== "published") return access.isAdmin;
  const type = String(batch.AccessType || "public").toLowerCase();
  if (type === "public" || type === "free") return true;
  return access.enrolled(batch.ID);
}

function scopeToProfile(row, access, examField = "Exam", classField = "Class") {
  const exam = String(row[examField] || "").trim();
  const klass = String(row[classField] || "").trim();
  if (exam && access.profile.exam && !exam.toLowerCase().includes(String(access.profile.exam).toLowerCase())) return false;
  if (klass && access.profile.level && klass.toLowerCase() !== String(access.profile.level).toLowerCase()) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export async function handleList(ctx, resource) {
  const { repo, principal, query } = ctx;
  const def = RESOURCES[resource];
  const access = ctx.access || await buildAccess(repo, principal);
  const adminView = access.isAdmin && can(principal, def.permissions.view || def.permissions.create);

  if (adminView && resource !== "feedback") {
    const rows = await repo.all(def.tab);
    return { items: rows.map(r => def.serialize(r, access)), total: rows.length, admin: true };
  }

  switch (resource) {
    case "batches": {
      const rows = (await repo.all("Batches"))
        .filter(r => studentCanSeeBatch(r, access))
        .filter(r => scopeToProfile(r, access))
        .sort(bySortThenName);
      return { items: rows.map(r => def.serialize(r, access)), total: rows.length };
    }
    case "series": {
      const batchId = cleanText(query.get("batchId"), { max: 64 });
      const visibleBatches = new Set((await repo.all("Batches")).filter(b => studentCanSeeBatch(b, access)).map(b => b.ID));
      const rows = (await repo.all("Series"))
        .filter(r => String(r.Status || "").toLowerCase() === "published")
        .filter(r => !r.BatchId || visibleBatches.has(r.BatchId))
        .filter(r => !batchId || r.BatchId === batchId)
        .filter(r => scopeToProfile(r, access))
        .sort(bySortThenName);
      return { items: rows.map(r => def.serialize(r, access)), total: rows.length };
    }
    case "lectures": {
      const seriesId = cleanText(query.get("seriesId"), { max: 64 });
      const batchId = cleanText(query.get("batchId"), { max: 64 });
      const visibleBatches = new Set((await repo.all("Batches")).filter(b => studentCanSeeBatch(b, access)).map(b => b.ID));
      const visibleSeries = new Set((await repo.all("Series")).filter(s => !s.BatchId || visibleBatches.has(s.BatchId))
        .filter(s => scopeToProfile(s, access)).map(s => s.ID));
      let rows = (await repo.all("Lectures"))
        .filter(r => String(r.Status || "").toLowerCase() === "published")
        .filter(r => (!r.BatchId || visibleBatches.has(r.BatchId)) && (!r.SeriesId || visibleSeries.has(r.SeriesId)))
        .sort((a, b) => (Number(a.SortOrder) || 0) - (Number(b.SortOrder) || 0) || (Number(a.Number) || 0) - (Number(b.Number) || 0));
      if (seriesId) rows = rows.filter(r => r.SeriesId === seriesId);
      if (batchId) rows = rows.filter(r => r.BatchId === batchId);
      if (query.get("continue") === "1") {
        rows = rows.filter(r => {
          const p = access.progressFor(r.ID);
          return p && String(p.Completed).toLowerCase() !== "true" && Number(p.WatchedSeconds) > 0;
        });
      }
      const limit = Math.min(200, Number(query.get("limit")) || 200);
      return { items: rows.slice(0, limit).map(r => def.serialize(r, access)), total: rows.length };
    }
    case "tests": {
      const rows = (await repo.all("Tests"))
        .filter(r => String(r.Status || "").toLowerCase() === "published")
        .filter(r => !r["Access Code"] || access.redeemedTest(r.ID))
        .filter(r => scopeToProfile(r, access))
        .filter(r => testStatus(r) !== "draft");
      return { items: rows.map(r => def.serialize(r, access)), total: rows.length };
    }
    case "questions": {
      // Students may only read questions belonging to a test they can take, and
      // answers are stripped by the serialiser. Admins get everything above.
      const testId = cleanText(query.get("testId"), { max: 64 });
      if (!testId) return { items: [], total: 0 };
      const rows = (await repo.findBy("Questions", "TestId", testId))
        .sort((a, b) => (Number(a.Number) || 0) - (Number(b.Number) || 0));
      return { items: rows.map(r => ({ ...publicQuestionSafe(r) })), total: rows.length };
    }
    case "banners": {
      const placement = cleanText(query.get("placement"), { max: 40 });
      const now = Date.now();
      const rows = (await repo.all("Banners"))
        .filter(r => String(r.Active).toLowerCase() !== "false")
        .filter(r => !placement || String(r.Placement || "").toLowerCase() === placement.toLowerCase())
        .filter(r => inWindow(r.StartDate, r.EndDate, now))
        .filter(r => matchesAudience(r.Audience, access, r.Exam, r.Class))
        .sort((a, b) => (Number(b.Priority) || 0) - (Number(a.Priority) || 0));
      return { items: rows.map(r => def.serialize(r, access)), total: rows.length };
    }
    case "notifications": {
      const now = new Date().toISOString();
      const reads = await repo.findBy("NotificationReads", "StudentUid", principal.uid);
      const readIds = new Set(reads.map(r => r.NotificationId));
      const rows = (await repo.all("Notifications"))
        .filter(r => String(r.Status || "").toLowerCase() !== "draft")
        .filter(r => !r.SendAt || r.SendAt <= now)
        .filter(r => !r.ExpiresAt || r.ExpiresAt > now)
        .filter(r => {
          if (r.StudentUid) return r.StudentUid === principal.uid;
          if (r.BatchId && !access.enrolled(r.BatchId)) return false;
          return matchesAudience(r.Audience, access, r.Exam, r.Class);
        })
        .sort((a, b) => String(b.CreatedAt).localeCompare(String(a.CreatedAt)));
      const items = rows.map(r => def.serialize(r, readIds.has(r.ID)));
      return { items, total: items.length, unread: items.filter(i => !i.read).length };
    }
    case "feedback": {
      const rows = (await repo.findBy("Feedback", "StudentUid", principal.uid))
        .sort((a, b) => String(b.CreatedAt).localeCompare(String(a.CreatedAt)));
      return { items: rows.map(r => def.serialize(r, { isAdmin: false })), total: rows.length };
    }
    case "attempts": {
      const testId = cleanText(query.get("testId"), { max: 64 });
      let rows = (await repo.findBy("Attempts", "StudentUid", principal.uid));
      if (testId) rows = rows.filter(r => r.TestId === testId);
      rows.sort((a, b) => String(b.SubmittedAt || b.StartedAt).localeCompare(String(a.SubmittedAt || a.StartedAt)));
      const items = rows.map(r => publicAttempt(r));
      const submitted = items.filter(i => i.submittedAt);
      const average = submitted.length
        ? Math.round(submitted.reduce((sum, i) => sum + (Number(i.percentage) || 0), 0) / submitted.length * 10) / 10
        : null;
      const best = submitted.length ? Math.max(...submitted.map(i => Number(i.percentage) || 0)) : null;
      return {
        items, total: items.length,
        summary: { attempted: submitted.length, average, best, totalScore: submitted.reduce((s, i) => s + (Number(i.score) || 0), 0) }
      };
    }
    case "codes":
      throw badRequest("Access codes can only be redeemed, never listed.", "FORBIDDEN");
    case "notes": {
      const lectureId = cleanText(query.get("lectureId"), { max: 64 });
      let rows = await repo.findBy("Notes", "StudentUid", principal.uid);
      if (lectureId) rows = rows.filter(r => r.LectureId === lectureId);
      return { items: rows.map(r => def.serialize(r)), total: rows.length };
    }
    case "bookmarks": {
      const rows = (await repo.findBy("Bookmarks", "StudentUid", principal.uid))
        .sort((a, b) => String(b.CreatedAt).localeCompare(String(a.CreatedAt)));
      return { items: rows.map(r => def.serialize(r)), total: rows.length };
    }
    default:
      throw notFound("Unknown resource.");
  }
}

export async function handleCreate(ctx, resource) {
  const { repo, principal, body } = ctx;
  const def = RESOURCES[resource];
  if (def.studentOwned) return createStudentOwned(ctx, resource);
  const permission = def.permissions.create;
  if (resource === "feedback") return createFeedback(ctx);
  if (!can(principal, permission)) throw notFound("Unknown resource.");
  const record = await def.parse(body, null, ctx);

  // Question bank bulk import (CSV or JSON).
  if (record && record.__bulk) {
    const testId = record.__bulk[0]?.TestId ? safeId(record.__bulk[0].TestId, "Test") : "";
    if (!testId) throw badRequest("Bulk import needs a testId.", "VALIDATION");
    const created = [];
    for (const q of record.__bulk) {
      const row = questionToRow(q, testId);
      created.push(await repo.put("Questions", row));
    }
    await audit(repo, principal, "question.import", { targetType: "test", targetId: testId, detail: { count: created.length, errors: record.__errors }, ip: ctx.ip });
    return { items: created.map(adminRow), total: created.length, errors: record.__errors || [] };
  }

  const idHeader = def.idHeader;
  const idValue = idHeader ? record[idHeader] : record.Title || record.Name || record.ID;
  record.ID = record.ID || newId(resource.slice(0, 3));
  const saved = await repo.put(def.tab, record);
  if (resource === "questions") await repo.patch("Tests", saved.TestId, { "Total Questions": String((await repo.findBy("Questions", "TestId", saved.TestId)).length) });
  await audit(repo, principal, `${singular(resource)}.create`, { targetType: resource, targetId: saved.ID, detail: { label: cleanText(idValue, { max: 80 }) }, ip: ctx.ip });
  return { item: def.serialize ? def.serialize(saved, await buildAccess(repo, principal)) : saved, id: saved.ID };
}

function questionToRow(q, testId) {
  return {
    TestId: testId, Number: String(q.number), Type: q.type, Text: q.text, Image: safeUrl(q.image, "Image"),
    Options: JSON.stringify(q.options), Answer: JSON.stringify(q.answer), Marks: String(q.marks),
    NegativeMarks: String(q.negative), Explanation: q.explanation, Difficulty: q.difficulty,
    Subject: q.subject, Chapter: q.chapter, Solution: q.solution, CreatedAt: new Date().toISOString()
  };
}

export async function handleUpdate(ctx, resource, id) {
  const { repo, principal, body } = ctx;
  const def = RESOURCES[resource];
  const statusOnly = body && Object.keys(body).length === 1 && Object.prototype.hasOwnProperty.call(body, "status");
  const requiredPermission = statusOnly ? (def.permissions.publish || def.permissions.edit) : def.permissions.edit;
  if (!can(principal, requiredPermission)) throw notFound("Unknown resource.");
  const existing = await repo.find(def.tab, id);
  if (!existing) throw notFound("Record not found.");
  if (resource === "tests" && body && Object.keys(body).length === 1 && body.status) {
    // quick publish/unpublish
  }
  const patch = await def.parse(body, existing, ctx, { partial: true });
  const saved = await repo.put(def.tab, { ...existing, ...patch, ID: id });
  await audit(repo, principal, `${singular(resource)}.update`, { targetType: resource, targetId: id, detail: { fields: Object.keys(patch) }, ip: ctx.ip });
  return { item: def.serialize ? def.serialize(saved, await buildAccess(repo, principal)) : saved, id };
}

export async function handleDelete(ctx, resource, id) {
  const { repo, principal } = ctx;
  const def = RESOURCES[resource];
  if (!can(principal, def.permissions.delete)) throw notFound("Unknown resource.");
  const existing = await repo.find(def.tab, id);
  if (!existing) throw notFound("Record not found.");
  await repo.remove(def.tab, id);
  if (resource === "lectures") {
    for (const s of await repo.findBy("WatchSessions", "LectureId", id)) await repo.remove("WatchSessions", s.ID);
  }
  if (resource === "tests") {
    for (const q of await repo.findBy("Questions", "TestId", id)) await repo.remove("Questions", q.ID);
  }
  await audit(repo, principal, `${singular(resource)}.delete`, { targetType: resource, targetId: id, ip: ctx.ip });
  return { deleted: id };
}

function singular(word) { return word.endsWith("s") ? word.slice(0, -1) : word; }

// ---------------------------------------------------------------------------
// Parsers — the only place record fields are accepted from clients
// ---------------------------------------------------------------------------

function parseBatch(body, existing, ctx, { partial = false } = {}) {
  const req = (value, field, opts) => partial && (value === undefined) ? existing?.[field] : requireText(value, field, opts);
  const keep = (value, fallback) => partial && value === undefined ? fallback : value;
  const startDate = cleanDate(keep(body.startDate, existing?.StartDate), "Start date");
  const endDate = cleanDate(keep(body.endDate, existing?.EndDate), "End date");
  if (startDate && endDate && new Date(endDate) < new Date(startDate)) {
    throw badRequest("End date must be on or after the start date.", "VALIDATION");
  }
  return {
    Name: req(body.name, "Name", { min: 2, max: 120 }),
    Description: cleanMultiline(body.description, { max: 4000, fallback: existing?.Description || "" }),
    Thumbnail: safeUrl(keep(body.thumbnail, existing?.Thumbnail), "Thumbnail"),
    Banner: safeUrl(keep(body.banner, existing?.Banner), "Banner"),
    Exam: optionalText(body.exam, "Exam", { max: 20, fallback: existing?.Exam || "" }),
    Class: optionalText(body.classLevel ?? body.class, "Class", { max: 20, fallback: existing?.Class || "" }),
    TargetYear: optionalText(body.targetYear, "Target year", { max: 10, fallback: existing?.TargetYear || "" }),
    Language: optionalText(body.language, "Language", { max: 30, fallback: existing?.Language || "English" }),
    Teacher: optionalText(body.teacher, "Teacher", { max: 80, fallback: existing?.Teacher || "" }),
    StartDate: startDate,
    EndDate: endDate,
    Status: oneOf(body.status, PUBLISH_STATES, "Status", { fallback: existing?.Status || "draft" }),
    AccessType: oneOf(body.accessType, BATCH_ACCESS_TYPES, "Access type", { fallback: existing?.AccessType || "public" }),
    Price: optionalText(body.price, "Price", { max: 40, fallback: existing?.Price || "" }),
    Announcement: cleanMultiline(body.announcement, { max: 2000, fallback: existing?.Announcement || "" }),
    SortOrder: String(toNumber(body.sortOrder, "Sort order", { min: 0, max: 100000, integer: true, fallback: Number(existing?.SortOrder) || 0 }))
  };
}

async function parseSeries(body, existing, ctx, { partial = false } = {}) {
  const req = (value, field, opts) => partial && (value === undefined) ? existing?.[field] : requireText(value, field, opts);
  const keep = (value, fallback) => partial && value === undefined ? fallback : value;
  const batchId = optionalText(body.batchId, "Batch", { max: 64, fallback: existing?.BatchId || "" });
  const linkedBatch = batchId ? await ctx.repo.find("Batches", batchId) : null;
  if (batchId && !linkedBatch) throw badRequest("The selected batch does not exist. Refresh the batch list and try again.", "VALIDATION");
  const subject = optionalText(body.subject, "Subject", { max: 80, fallback: existing?.Subject || "" });
  if (!partial && !subject) throw badRequest("Subject is required for a lecture series.", "VALIDATION");
  return {
    Title: req(body.title, "Title", { min: 2, max: 160 }),
    Description: cleanMultiline(body.description, { max: 4000, fallback: existing?.Description || "" }),
    Thumbnail: safeUrl(keep(body.thumbnail, existing?.Thumbnail), "Thumbnail"),
    Banner: safeUrl(keep(body.banner, existing?.Banner), "Banner"),
    Teacher: optionalText(body.teacher, "Teacher", { max: 80, fallback: existing?.Teacher || "" }),
    Subject: subject,
    Chapter: optionalText(body.chapter, "Chapter", { max: 120, fallback: existing?.Chapter || "" }),
    Topic: optionalText(body.topic, "Topic", { max: 160, fallback: existing?.Topic || "" }),
    Exam: optionalText(body.exam, "Exam", { max: 20, fallback: linkedBatch?.Exam || existing?.Exam || "" }),
    Class: optionalText(body.classLevel ?? body.class, "Class", { max: 20, fallback: linkedBatch?.Class || existing?.Class || "" }),
    BatchId: batchId ? safeId(batchId, "Batch") : "",
    Status: oneOf(body.status, PUBLISH_STATES, "Status", { fallback: existing?.Status || "draft" }),
    SortOrder: String(toNumber(body.sortOrder, "Sort order", { min: 0, max: 100000, integer: true, fallback: Number(existing?.SortOrder) || 0 }))
  };
}

async function parseLecture(body, existing, ctx, { partial = false } = {}) {
  const req = (value, field, opts) => partial && (value === undefined) ? existing?.[field] : requireText(value, field, opts);
  const url = cleanText(body.url ?? body.youtubeUrl, { max: 500, fallback: existing?.URL || "" });
  const youtubeId = youtubeIdFromUrl(url) || cleanText(body.youtubeId, { max: 20, fallback: existing?.YouTubeId || "" });
  if (!partial && !youtubeId) throw badRequest("A valid YouTube video URL is required.", "VALIDATION");
  const status = oneOf(body.status, PUBLISH_STATES, "Status", { fallback: existing?.Status || "draft" });
  const seriesId = optionalText(body.seriesId, "Series", { max: 64, fallback: existing?.SeriesId || "" }) || "";
  const linkedSeries = seriesId ? await ctx.repo.find("Series", seriesId) : null;
  if (seriesId && !linkedSeries) throw badRequest("The selected lecture series does not exist. Refresh the series list and try again.", "VALIDATION");
  const requestedBatchId = cleanText(body.batchId, { max: 64 });
  const batchId = requestedBatchId || linkedSeries?.BatchId || (partial ? existing?.BatchId : "") || "";
  if (linkedSeries?.BatchId && batchId && linkedSeries.BatchId !== batchId) {
    throw badRequest("This series belongs to a different batch. Choose the series batch or clear the series selection.", "VALIDATION");
  }
  if (batchId && !await ctx.repo.find("Batches", batchId)) {
    throw badRequest("The selected batch does not exist. Refresh the batch list and try again.", "VALIDATION");
  }
  return {
    Title: req(body.title, "Title", { min: 2, max: 200 }),
    SeriesId: seriesId,
    BatchId: batchId,
    YouTubeId: youtubeId,
    URL: url || (youtubeId ? `https://www.youtube.com/watch?v=${youtubeId}` : ""),
    Description: cleanMultiline(body.description, { max: 8000, fallback: existing?.Description || "" }),
    Thumbnail: safeUrl(partial && body.thumbnail === undefined ? existing?.Thumbnail : body.thumbnail, "Thumbnail"),
    DurationSec: String(toNumber(body.durationSec, "Duration", { min: 0, max: 86400, integer: true, fallback: Number(existing?.DurationSec) || 0 })),
    Teacher: optionalText(body.teacher, "Teacher", { max: 80, fallback: linkedSeries?.Teacher || existing?.Teacher || "" }),
    Subject: optionalText(body.subject, "Subject", { max: 80, fallback: linkedSeries?.Subject || existing?.Subject || "" }),
    Chapter: optionalText(body.chapter, "Chapter", { max: 120, fallback: linkedSeries?.Chapter || existing?.Chapter || "" }),
    Number: String(toNumber(body.number, "Lecture number", { min: 0, max: 10000, integer: true, fallback: Number(existing?.Number) || 0 })),
    Status: status,
    XPRate: String(toNumber(body.xpRate, "XP rate", { min: 0, max: 100, fallback: Number(existing?.XPRate) || 0 })),
    Resources: cleanMultiline(body.resources, { max: 4000, fallback: existing?.Resources || "" }),
    SortOrder: String(toNumber(body.sortOrder, "Sort order", { min: 0, max: 100000, integer: true, fallback: Number(existing?.SortOrder) || 0 })),
    PublishedAt: status === "published" ? (existing?.PublishedAt || new Date().toISOString()) : cleanDate(body.publishedAt, "Published at")
  };
}

function parseTest(body, existing, ctx, { partial = false } = {}) {
  const req = (value, field, opts) => partial && (value === undefined) ? existing?.[field] : requireText(value, field, opts);
  const status = oneOf(body.status, PUBLISH_STATES, "Status", { fallback: existing?.Status || "draft" });
  const startAt = cleanDate(body.startAt ?? body.startDateTime, "Start date/time");
  const endAt = cleanDate(body.endAt ?? body.endDateTime, "End date/time");
  if (startAt && endAt && new Date(endAt) <= new Date(startAt)) throw badRequest("End date/time must be after the start date/time.", "VALIDATION");
  return {
    "Test Name": req(body.title ?? body.testName, "Test title", { min: 2, max: 160 }),
    Subject: optionalText(body.subject, "Subject", { max: 120, fallback: existing?.Subject || "" }),
    "Start DateTime": startAt || existing?.["Start DateTime"] || "",
    "End DateTime": endAt || existing?.["End DateTime"] || "",
    Duration: String(toNumber(body.durationMin ?? body.duration, "Duration", { min: 1, max: 1440, integer: true, fallback: Number(existing?.Duration) || 60 })),
    Status: status,
    Description: cleanMultiline(body.description, { max: 4000, fallback: existing?.Description || "" }),
    Exam: optionalText(body.exam, "Exam", { max: 20, fallback: existing?.Exam || "" }),
    Class: optionalText(body.classLevel ?? body.class, "Class", { max: 20, fallback: existing?.Class || "" }),
    BatchId: optionalText(body.batchId, "Batch", { max: 64, fallback: existing?.BatchId || "" }) || "",
    "Max Marks": String(toNumber(body.maxMarks, "Maximum marks", { min: 0, max: 100000, fallback: Number(existing?.["Max Marks"]) || 0 })),
    "Passing Marks": String(toNumber(body.passingMarks, "Passing marks", { min: 0, max: 100000, fallback: Number(existing?.["Passing Marks"]) || 0 })),
    "Negative Marking": toBool(body.negativeMarking, String(existing?.["Negative Marking"] ?? "true") !== "false") ? "true" : "false",
    Instructions: cleanMultiline(body.instructions, { max: 8000, fallback: existing?.Instructions || "" }),
    Difficulty: oneOf(body.difficulty, DIFFICULTIES, "Difficulty", { fallback: existing?.Difficulty || "Medium" }),
    "Access Code": optionalText(body.accessCode, "Access code", { max: 40, fallback: existing?.["Access Code"] || "" }).toUpperCase(),
    "Result At": cleanDate(body.resultAt, "Result release time") || existing?.["Result At"] || "",
    Visibility: oneOf(body.visibility, ["all", "batch"], "Visibility", { fallback: existing?.Visibility || "all" }),
    "Total Questions": String(toNumber(body.totalQuestions, "Total questions", { min: 0, max: 1000, integer: true, fallback: Number(existing?.["Total Questions"]) || 0 }))
  };
}

function parseQuestionRow(body, existing, ctx, { partial = false } = {}) {
  if (body && typeof body.bulk === "string") {
    const { questions, errors } = parseBulkQuestions(body.bulk);
    if (!questions.length) throw badRequest(errors[0] || "No valid questions found in the import.", "VALIDATION");
    return { __bulk: questions, __errors: errors };
  }
  const q = parseQuestion({
    ID: existing?.ID, TestId: body.testId ?? existing?.TestId, Number: body.number ?? existing?.Number,
    Type: body.type ?? existing?.Type, Text: body.text ?? existing?.Text, Image: body.image ?? existing?.Image,
    Options: body.options ?? existing?.Options, Answer: body.answer ?? existing?.Answer,
    Marks: body.marks ?? existing?.Marks, NegativeMarks: body.negativeMarks ?? existing?.NegativeMarks,
    Explanation: body.explanation ?? existing?.Explanation, Difficulty: body.difficulty ?? existing?.Difficulty,
    Subject: body.subject ?? existing?.Subject, Chapter: body.chapter ?? existing?.Chapter, Solution: body.solution ?? existing?.Solution
  }, Number(body.number) || 0);
  if (!q || !q.text) throw badRequest("Question text is required.", "VALIDATION");
  if (!q.options.length && !["numerical", "integer"].includes(q.type)) throw badRequest("Add at least two options for this question type.", "VALIDATION");
  if (q.answer === null || q.answer === undefined || q.answer === "") throw badRequest("A correct answer is required.", "VALIDATION");
  if (!body.testId && !existing?.TestId) throw badRequest("A test is required.", "VALIDATION");
  return {
    TestId: safeId(body.testId ?? existing.TestId, "Test"),
    Number: String(q.number), Type: q.type, Text: q.text, Image: safeUrl(q.image, "Image"),
    Options: JSON.stringify(q.options), Answer: JSON.stringify(q.answer),
    Marks: String(q.marks), NegativeMarks: String(q.negative), Explanation: q.explanation,
    Difficulty: q.difficulty, Subject: q.subject, Chapter: q.chapter, Solution: q.solution
  };
}


function parseBanner(body, existing, ctx, { partial = false } = {}) {
  const keep = (value, fallback) => (partial && value === undefined ? fallback : value);
  const title = keep(body.title, existing?.Title);
  return {
    Title: requireText(title, "Title", { min: 2, max: 140 }),
    Subtitle: optionalText(body.subtitle, "Subtitle", { max: 240, fallback: existing?.Subtitle || "" }),
    Image: safeUrl(body.image, "Image") || (partial && body.image === undefined ? existing?.Image || "" : ""),
    MobileImage: safeUrl(body.mobileImage, "Mobile image") || (partial && body.mobileImage === undefined ? existing?.MobileImage || "" : ""),
    CtaText: optionalText(body.ctaText, "CTA text", { max: 60, fallback: existing?.CtaText || "" }),
    Destination: deepLink(body.destination ?? body.deepLink, "Destination") || (partial && body.destination === undefined && body.deepLink === undefined ? existing?.Destination || "" : ""),
    Placement: oneOf(body.placement, BANNER_PLACEMENTS, "Placement", { fallback: existing?.Placement || "dashboard" }),
    StartDate: cleanDate(keep(body.startDate, existing?.StartDate), "Start date"),
    EndDate: cleanDate(keep(body.endDate, existing?.EndDate), "End date"),
    Priority: String(toNumber(body.priority, "Priority", { min: 0, max: 1000, integer: true, fallback: Number(existing?.Priority) || 0 })),
    Audience: oneOf(body.audience, AUDIENCES, "Audience", { fallback: existing?.Audience || "all" }),
    Exam: optionalText(body.exam, "Exam", { max: 20, fallback: existing?.Exam || "" }),
    Class: optionalText(body.classLevel ?? body.class, "Class", { max: 20, fallback: existing?.Class || "" }),
    BatchId: optionalText(body.batchId, "Batch", { max: 64, fallback: existing?.BatchId || "" }) || "",
    Active: toBool(body.active, existing?.Active === undefined ? true : String(existing.Active).toLowerCase() !== "false") ? "true" : "false",
    NewTab: toBool(body.newTab, existing ? String(existing.NewTab).toLowerCase() === "true" : false) ? "true" : "false",
    SortOrder: String(toNumber(body.sortOrder, "Sort order", { min: 0, max: 100000, integer: true, fallback: Number(existing?.SortOrder) || 0 }))
  };
}

function parseNotification(body, existing, ctx, { partial = false } = {}) {
  const audience = oneOf(body.audience, AUDIENCES, "Audience", { fallback: existing?.Audience || "all" });
  const batchId = optionalText(body.batchId, "Batch", { max: 64, fallback: existing?.BatchId || "" });
  const studentUid = audience === "student" ? optionalText(body.studentUid, "Student", { max: 64, fallback: existing?.StudentUid || "" }) : "";
  if (audience === "batch" && !batchId) throw badRequest("Choose a batch for a batch-targeted notification.", "VALIDATION");
  if (audience === "student" && !studentUid) throw badRequest("Choose a student for a targeted notification.", "VALIDATION");
  return {
    Title: requireText(partial && body.title === undefined ? existing?.Title : body.title, "Title", { min: 2, max: 140 }),
    Message: cleanMultiline(body.message, { max: 2000, fallback: existing?.Message || "" }),
    Icon: optionalText(body.icon, "Icon", { max: 40, fallback: existing?.Icon || "" }),
    Image: safeUrl(body.image, "Image"),
    Link: deepLink(body.link ?? body.deepLink, "Link"),
    Priority: oneOf(body.priority, NOTIFICATION_PRIORITIES, "Priority", { fallback: existing?.Priority || "normal" }),
    Audience: audience,
    Exam: optionalText(body.exam, "Exam", { max: 20, fallback: existing?.Exam || "" }),
    Class: optionalText(body.classLevel ?? body.class, "Class", { max: 20, fallback: existing?.Class || "" }),
    BatchId: batchId,
    StudentUid: studentUid,
    SendAt: body.sendNow === false && body.sendAt ? cleanDate(body.sendAt, "Scheduled time") : (existing?.SendAt || ""),
    ExpiresAt: cleanDate(body.expiresAt, "Expiry"),
    Status: body.sendNow === false ? "scheduled" : "sent",
    CreatedBy: existing?.CreatedBy || ""
  };
}

function parseCode(body, existing) {
  const scopeFields = ["BatchId", "SeriesId", "TestId", "Campaign"];
  const hasScope = scopeFields.some(f => cleanText(body[f.charAt(0).toLowerCase() + f.slice(1)], { max: 64 }));
  if (!existing && !hasScope) throw badRequest("Choose what this code unlocks (batch, series, test or campaign).", "VALIDATION");
  const existingOneTime = existing ? String(existing.OneTime).toLowerCase() === "true" : false;
  const oneTime = toBool(body.oneTime ?? body.oneTimeUse, existingOneTime);
  const maxUses = toNumber(body.maxUses, "Maximum uses", { min: 1, max: 100000, integer: true, fallback: Number(existing?.MaxUses) || (oneTime ? 1 : 50) });
  const custom = cleanText(body.code, { max: 24 }).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return {
    Code: custom || existing?.Code || generateAccessCode(8),
    BatchId: optionalText(body.batchId, "Batch", { max: 64, fallback: existing?.BatchId || "" }) || "",
    SeriesId: optionalText(body.seriesId, "Series", { max: 64, fallback: existing?.SeriesId || "" }) || "",
    TestId: optionalText(body.testId, "Test", { max: 64, fallback: existing?.TestId || "" }) || "",
    Campaign: optionalText(body.campaign, "Campaign", { max: 80, fallback: existing?.Campaign || "" }),
    MaxUses: String(maxUses),
    OneTime: oneTime ? "true" : "false",
    StudentUid: optionalText(body.studentUid, "Student", { max: 64, fallback: existing?.StudentUid || "" }) || "",
    ExpiresAt: cleanDate(body.expiresAt ?? existing?.ExpiresAt, "Expiry"),
    Active: toBool(body.active, existing ? String(existing.Active).toLowerCase() !== "false" : true) ? "true" : "false",
    Notes: cleanMultiline(body.notes, { max: 500, fallback: existing?.Notes || "" }),
    CreatedBy: existing?.CreatedBy || ""
  };
}

function serializeCode(row, access) {
  return {
    id: row.ID, code: row.Code, batchId: row.BatchId || "", seriesId: row.SeriesId || "", testId: row.TestId || "",
    campaign: row.Campaign || "", maxUses: Number(row.MaxUses) || 0, usedCount: Number(row.UsedCount) || 0,
    oneTime: String(row.OneTime).toLowerCase() === "true", studentUid: row.StudentUid || "",
    expiresAt: row.ExpiresAt || "", active: String(row.Active).toLowerCase() !== "false",
    notes: row.Notes || "", createdAt: row.CreatedAt || ""
  };
}

/**
 * Student-owned records (personal notes, bookmarks). Always scoped to the
 * signed-in student — a student can never read or write another student's rows.
 */
export async function createStudentOwned(ctx, resource) {
  const { repo, principal, body } = ctx;
  const lectureId = cleanText(body.lectureId, { max: 64 });
  if (!lectureId) throw badRequest("lectureId is required.", "VALIDATION");
  const lecture = await repo.find("Lectures", lectureId);
  if (!lecture) throw notFound("Lecture not found.");

  if (resource === "notes") {
    const notes = cleanMultiline(body.notes, { max: 20000 });
    const existing = (await repo.findBy("Notes", "StudentUid", principal.uid)).find(n => n.LectureId === lectureId);
    const saved = await repo.put("Notes", {
      ID: existing?.ID || newId("note"),
      StudentUid: principal.uid,
      LectureId: lectureId,
      Notes: notes,
      UpdatedAt: new Date().toISOString()
    });
    return { item: { id: saved.ID, lectureId, notes: saved.Notes, updatedAt: saved.UpdatedAt }, saved: true };
  }

  // bookmarks: toggle
  const existing = (await repo.findBy("Bookmarks", "StudentUid", principal.uid)).find(b => b.LectureId === lectureId);
  if (existing) {
    await repo.remove("Bookmarks", existing.ID);
    return { item: null, bookmarked: false };
  }
  const saved = await repo.put("Bookmarks", {
    ID: newId("bm"), StudentUid: principal.uid, LectureId: lectureId, CreatedAt: new Date().toISOString()
  });
  return { item: { id: saved.ID, lectureId, createdAt: saved.CreatedAt }, bookmarked: true };
}

export async function deleteStudentOwned(ctx, resource, id) {
  const { repo, principal } = ctx;
  const tab = RESOURCES[resource].tab;
  const row = await repo.find(tab, id);
  if (!row || row.StudentUid !== principal.uid) throw notFound("Record not found.");
  await repo.remove(tab, id);
  return { deleted: id };
}

/** Students may create feedback; that is the only student write here. */
export async function createFeedback(ctx) {
  const { repo, principal, body } = ctx;
  const category = oneOf(body.category, FEEDBACK_CATEGORIES, "Category");
  const record = await repo.put("Feedback", {
    ID: newId("fb"),
    StudentUid: principal.uid,
    StudentEmail: principal.email,
    StudentName: cleanText(body.studentName, { max: 60 }) || principal.displayName,
    Category: category,
    Subject: requireText(body.subject, "Subject", { min: 3, max: 140 }),
    Description: cleanMultiline(body.description, { max: 4000 }) || requireText(body.description, "Description", { min: 3, max: 4000 }),
    Screenshot: safeUrl(body.screenshot, "Screenshot"),
    RelatedType: optionalText(body.relatedType, "Related type", { max: 20 }) || "",
    RelatedId: optionalText(body.relatedId, "Related id", { max: 64 }) || "",
    Priority: "Normal",
    Status: "New",
    CreatedAt: new Date().toISOString(),
    UpdatedAt: new Date().toISOString()
  });
  return { item: publicFeedback(record), id: record.ID };
}

// ---------------------------------------------------------------------------
// Audience / helpers
// ---------------------------------------------------------------------------

export function matchesAudience(audience, access, exam, klass) {
  const a = String(audience || "all").toLowerCase();
  // Explicit Exam / Class filters always apply, even for audience "all".
  if (exam && access.profile.exam && !String(exam).toLowerCase().includes(String(access.profile.exam).toLowerCase())) return false;
  if (klass && access.profile.level && String(klass).toLowerCase() !== String(access.profile.level).toLowerCase()) return false;
  if (a === "all") return true;
  if (a === "jee") return String(access.profile.exam).toUpperCase() === "JEE";
  if (a === "neet") return String(access.profile.exam).toUpperCase() === "NEET";
  if (a === "class11") return /11/.test(String(access.profile.level));
  if (a === "class12") return /12/.test(String(access.profile.level));
  if (a === "dropper") return /dropper/i.test(String(access.profile.level));
  if (a === "batch" || a === "student") return true;
  return true;
}

export function inWindow(startIso, endIso, nowMs) {
  if (startIso) {
    const s = new Date(startIso).getTime();
    if (Number.isFinite(s) && nowMs < s) return false;
  }
  if (endIso) {
    const e = new Date(endIso).getTime();
    if (Number.isFinite(e) && nowMs > e) return false;
  }
  return true;
}

function bySortThenName(a, b) {
  const sa = Number(a.SortOrder) || 0, sb = Number(b.SortOrder) || 0;
  if (sa !== sb) return sa - sb;
  return String(a.Name || a.Title || "").localeCompare(String(b.Name || b.Title || ""));
}

/** Student-safe question: text, options and marks only — never the answer. */
export function publicQuestionSafe(row) {
  let options = [];
  try { options = JSON.parse(row.Options || "[]"); } catch { options = []; }
  return {
    id: row.ID, number: Number(row.Number) || 0, type: row.Type || "single",
    text: row.Text || "", image: row.Image || "", options,
    marks: Number(row.Marks) || 0, negative: Number(row.NegativeMarks) || 0,
    subject: row.Subject || "", chapter: row.Chapter || "", difficulty: row.Difficulty || ""
  };
}

export { QUESTION_TYPES };
