/**
 * Serialisers. These are the *only* way database rows leave the server.
 * They guarantee that secrets (access codes, correct answers, other students'
 * private data, admin permission blobs) are never exposed to clients.
 */
import { pickNumber } from "./sheetmap.js";

/** Fields a student may see about another student (leaderboard-safe). */
export function publicStudent(row) {
  return {
    uid: row.ID,
    name: row.Name || "Student",
    level: Number(row.Level) || 1,
    xp: Number(row.TotalXP) || 0,
    streak: Number(row.Streak) || 0,
    exam: row.Exam || "",
    avatarText: String(row.Name || "S").trim().charAt(0).toUpperCase()
  };
}

export function publicBatch(row, { enrolled = false } = {}) {
  return {
    id: row.ID,
    name: row.Name,
    description: row.Description || "",
    thumbnail: row.Thumbnail || "",
    banner: row.Banner || "",
    exam: row.Exam || "",
    classLevel: row.Class || "",
    targetYear: row.TargetYear || "",
    language: row.Language || "",
    teacher: row.Teacher || "",
    startDate: row.StartDate || "",
    endDate: row.EndDate || "",
    status: row.Status || "draft",
    accessType: (row.AccessType || "public").toLowerCase(),
    price: row.Price || "",
    announcement: row.Announcement || "",
    sortOrder: Number(row.SortOrder) || 0,
    enrolled
  };
}

export function publicSeries(row) {
  return {
    id: row.ID, title: row.Title, description: row.Description || "", thumbnail: row.Thumbnail || "",
    banner: row.Banner || "", teacher: row.Teacher || "", subject: row.Subject || "", chapter: row.Chapter || "",
    topic: row.Topic || "", exam: row.Exam || "", classLevel: row.Class || "", batchId: row.BatchId || "",
    status: row.Status || "draft", sortOrder: Number(row.SortOrder) || 0
  };
}

export function publicLecture(row, progress = null) {
  return {
    id: row.ID, seriesId: row.SeriesId || "", batchId: row.BatchId || "", title: row.Title,
    youtubeId: row.YouTubeId || "", url: row.URL || "", description: row.Description || "",
    thumbnail: row.Thumbnail || "", durationSec: Number(row.DurationSec) || 0, teacher: row.Teacher || "",
    subject: row.Subject || "", chapter: row.Chapter || "", number: Number(row.Number) || 0,
    status: row.Status || "draft", xpRate: Number(row.XPRate) || 0, resources: row.Resources || "",
    sortOrder: Number(row.SortOrder) || 0, publishedAt: row.PublishedAt || "",
    progress: progress ? {
      positionSec: Number(progress.LastPositionSec) || 0,
      watchedSeconds: Number(progress.WatchedSeconds) || 0,
      completed: String(progress.Completed).toLowerCase() === "true",
      updatedAt: progress.UpdatedAt || ""
    } : null
  };
}

/** Test definition for students: never includes the access code or answers. */
export function publicTest(row) {
  return {
    id: row.ID, title: row["Test Name"] || row.Title || "Test", subject: row.Subject || "",
    description: row.Description || "", durationMin: Number(row.Duration) || 0,
    startAt: row["Start DateTime"] || "", endAt: row["End DateTime"] || "", resultAt: row["Result At"] || "",
    status: row.Status || "draft", exam: row.Exam || "", classLevel: row.Class || "", batchId: row.BatchId || "",
    maxMarks: Number(row["Max Marks"]) || 0, passingMarks: Number(row["Passing Marks"]) || 0,
    negativeMarking: String(row["Negative Marking"] || "true").toLowerCase() !== "false",
    instructions: row.Instructions || "", difficulty: row.Difficulty || "", visibility: row.Visibility || "all",
    totalQuestions: Number(row["Total Questions"]) || 0,
    requiresCode: Boolean(row["Access Code"]),
    createdAt: row.CreatedAt || ""
  };
}

function parseJson(raw, fallback) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch { return fallback; }
}

/** Question row for admins — includes the answer, never sent to students. */
export function adminQuestion(row) {
  return {
    id: row.ID, testId: row.TestId || "", number: Number(row.Number) || 0, type: row.Type || "single",
    text: row.Text || "", image: row.Image || "", options: parseJson(row.Options, []), answer: parseJson(row.Answer, null),
    marks: Number(row.Marks) || 0, negativeMarks: Number(row.NegativeMarks) || 0, explanation: row.Explanation || "",
    difficulty: row.Difficulty || "Medium", subject: row.Subject || "", chapter: row.Chapter || "",
    solution: row.Solution || "", createdAt: row.CreatedAt || ""
  };
}

/** Full test definition for admins. */
export function adminTest(row) {
  return { ...publicTest(row), accessCode: row["Access Code"] || "" };
}

/** Attempt row → student-safe result. Correct answers only after release. */
export function publicAttempt(row, { includeDetail = false } = {}) {
  const out = {
    id: row.ID, testId: row.TestId, testTitle: row.TestTitle || "", studentUid: row.StudentUid,
    studentName: row.StudentName || "", startedAt: row.StartedAt || "", submittedAt: row.SubmittedAt || "",
    score: Number(row.Score) || 0, maxMarks: Number(row.MaxMarks) || 0,
    percentage: Number(row.Percentage) || 0, accuracy: Number(row.Accuracy) || 0,
    rank: row.Rank && row.Rank !== "null" ? Number(row.Rank) : null,
    percentile: row.Percentile && row.Percentile !== "null" ? Number(row.Percentile) : null,
    correct: Number(row.Correct) || 0, incorrect: Number(row.Incorrect) || 0, unattempted: Number(row.Unattempted) || 0,
    timeSpentSec: Number(row.TimeSpentSec) || 0,
    released: String(row.Released || "true").toLowerCase() !== "false",
    subjectSummary: parse(row.SubjectSummary), chapterSummary: parse(row.ChapterSummary)
  };
  if (includeDetail) {
    out.detail = parse(row.Detail);
    out.answers = parse(row.Answers);
  }
  return out;
}

function parse(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch { return null; }
}

export function publicNotification(row, read = false) {
  return {
    id: row.ID, title: row.Title, message: row.Message || "", icon: row.Icon || "", image: row.Image || "",
    link: row.Link || "", priority: row.Priority || "normal", createdAt: row.CreatedAt || "",
    sendAt: row.SendAt || "", expiresAt: row.ExpiresAt || "", read
  };
}

export function publicBanner(row) {
  return {
    id: row.ID, title: row.Title, subtitle: row.Subtitle || "", image: row.Image || "", mobileImage: row.MobileImage || "",
    ctaText: row.CtaText || "", destination: row.Destination || "", placement: row.Placement || "",
    priority: Number(row.Priority) || 0, active: String(row.Active).toLowerCase() !== "false",
    newTab: String(row.NewTab).toLowerCase() === "true", impressions: Number(row.Impressions) || 0,
    clicks: Number(row.Clicks) || 0, startDate: row.StartDate || "", endDate: row.EndDate || ""
  };
}

export function publicFeedback(row, { isAdmin = false } = {}) {
  return {
    id: row.ID, category: row.Category || "", subject: row.Subject || "", description: row.Description || "",
    status: row.Status || "New", priority: row.Priority || "Normal", createdAt: row.CreatedAt || "",
    reply: row.Reply || "", relatedType: row.RelatedType || "", relatedId: row.RelatedId || "",
    screenshot: row.Screenshot || "",
    ...(isAdmin ? {
      studentUid: row.StudentUid || "", studentEmail: row.StudentEmail || "", studentName: row.StudentName || "",
      assignedTo: row.AssignedTo || "", internalNotes: row.InternalNotes || ""
    } : {})
  };
}

export function adminRow(tab, row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.startsWith("__")) continue;
    out[k] = v;
  }
  out._tab = tab;
  return out;
}

export function numericFields(row, fields) {
  const out = {};
  for (const f of fields) out[f] = pickNumber(row, f);
  return out;
}
