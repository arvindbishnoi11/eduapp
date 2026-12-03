/**
 * Google Sheets schema + row⇄object mapping. Pure logic.
 *
 * Design rules:
 *  - Every collection is one sheet tab, row 1 = headers.
 *  - Every record has a stable unique `ID` (never a row number).
 *  - Missing tabs and missing header columns are created automatically;
 *    existing tabs, headers and rows are never overwritten or reordered.
 *  - Column lookup is by header *name* (case/space/punctuation insensitive), so
 *    an admin may reorder columns in the UI without breaking the app.
 */

/** Tabs that already existed in the user's spreadsheet — headers preserved verbatim. */
const LEGACY_TESTS_HEADERS = ["Test Name", "Subject", "Start DateTime", "End DateTime", "Duration", "Status", "Description"];
const LEGACY_RESULTS_HEADERS = ["Email", "Test Name", "Date", "Score", "Total Marks", "Percentage", "Rank"];

export const TABS = {
  Settings: ["ID", "Key", "Value", "UpdatedAt"],
  Students: ["ID", "Email", "Name", "Exam", "Class", "TargetYear", "Language", "DailyGoalMinutes", "Goals", "Status", "Onboarded", "CreatedAt", "UpdatedAt", "LastActiveDate", "TotalXP", "Level", "Streak", "StudyMinutes", "CompletedLectures", "TestsAttempted", "BestScore", "Achievements", "Role"],
  Admins: ["ID", "Email", "Name", "Role", "Status", "Permissions", "Notes", "CreatedBy", "CreatedAt", "UpdatedAt", "LastLoginAt"],
  AuditLogs: ["ID", "At", "ActorUid", "ActorEmail", "Action", "TargetType", "TargetId", "Detail", "IP"],
  Batches: ["ID", "Name", "Description", "Thumbnail", "Banner", "Exam", "Class", "TargetYear", "Language", "Teacher", "StartDate", "EndDate", "Status", "AccessType", "Price", "Announcement", "SortOrder", "CreatedAt", "UpdatedAt"],
  Series: ["ID", "Title", "Description", "Thumbnail", "Banner", "Teacher", "Subject", "Chapter", "Topic", "Exam", "Class", "BatchId", "Status", "SortOrder", "CreatedAt", "UpdatedAt"],
  Lectures: ["ID", "SeriesId", "BatchId", "Title", "YouTubeId", "URL", "Description", "Thumbnail", "DurationSec", "Teacher", "Subject", "Chapter", "Number", "Status", "XPRate", "Resources", "SortOrder", "PublishedAt", "CreatedAt", "UpdatedAt"],
  Tests: [...LEGACY_TESTS_HEADERS, "ID", "Exam", "Class", "BatchId", "Max Marks", "Passing Marks", "Negative Marking", "Instructions", "Difficulty", "Access Code", "Result At", "Visibility", "Total Questions", "CreatedAt", "UpdatedAt"],
  Questions: ["ID", "TestId", "Number", "Type", "Text", "Image", "Options", "Answer", "Marks", "NegativeMarks", "Explanation", "Difficulty", "Subject", "Chapter", "Solution", "CreatedAt"],
  Attempts: ["ID", "TestId", "TestTitle", "StudentUid", "StudentEmail", "StudentName", "StartedAt", "SubmittedAt", "Score", "MaxMarks", "Percentage", "Accuracy", "Rank", "Percentile", "Correct", "Incorrect", "Unattempted", "TimeSpentSec", "SubjectSummary", "ChapterSummary", "Answers", "Detail", "Released", "Status"],
  Results: [...LEGACY_RESULTS_HEADERS, "ID", "AttemptId"],
  Banners: ["ID", "Title", "Subtitle", "Image", "MobileImage", "CtaText", "Destination", "Placement", "StartDate", "EndDate", "Priority", "Audience", "Exam", "Class", "BatchId", "Active", "NewTab", "Impressions", "Clicks", "SortOrder", "CreatedAt", "UpdatedAt"],
  Notifications: ["ID", "Title", "Message", "Icon", "Image", "Link", "Priority", "Audience", "Exam", "Class", "BatchId", "StudentUid", "SendAt", "ExpiresAt", "Status", "CreatedBy", "CreatedAt"],
  NotificationReads: ["ID", "NotificationId", "StudentUid", "ReadAt"],
  Feedback: ["ID", "StudentUid", "StudentEmail", "StudentName", "Category", "Subject", "Description", "Screenshot", "RelatedType", "RelatedId", "Priority", "Status", "AssignedTo", "Reply", "InternalNotes", "CreatedAt", "UpdatedAt"],
  AccessCodes: ["ID", "Code", "BatchId", "SeriesId", "TestId", "Campaign", "MaxUses", "UsedCount", "OneTime", "StudentUid", "ExpiresAt", "Active", "Notes", "CreatedBy", "CreatedAt"],
  CodeRedemptions: ["ID", "CodeId", "Code", "StudentUid", "StudentEmail", "BatchId", "RedeemedAt"],
  WatchSessions: ["ID", "StudentUid", "LectureId", "SeriesId", "BatchId", "LastPositionSec", "DurationSec", "WatchedSeconds", "RealSeconds", "Completed", "LastHeartbeatAt", "LastIntervalEnd", "DailyXp", "Date", "UpdatedAt"],
  XpLedger: ["ID", "StudentUid", "LectureId", "SessionId", "Minutes", "Seconds", "XP", "Date", "At"],
  Enrollments: ["ID", "StudentUid", "BatchId", "Source", "Code", "EnrolledAt"],
  Bookmarks: ["ID", "StudentUid", "LectureId", "CreatedAt"],
  Notes: ["ID", "StudentUid", "LectureId", "Notes", "UpdatedAt"],
  Announcements: ["ID", "BatchId", "Title", "Body", "Pinned", "CreatedBy", "CreatedAt"]
};

export const TAB_NAMES = Object.keys(TABS);

/** Build the "ensure schema" plan: tabs to add + columns to append. */
export function schemaPlan(existingTabs, existingHeaders = {}) {
  const existing = new Set((existingTabs || []).map(t => String(t).trim()));
  const addTabs = [];
  const addColumns = [];
  for (const [name, headers] of Object.entries(TABS)) {
    if (!existing.has(name)) { addTabs.push({ title: name, headers }); continue; }
    // Preserve the exact existing column order. An empty existing tab must
    // start at column A (offset 0), not B; otherwise every field shifts.
    const current = (existingHeaders[name] || []).map(h => String(h ?? "").trim());
    while (current.length && !current[current.length - 1]) current.pop();
    const missing = headers.filter(h => !current.some(c => c && normKey(c) === normKey(h)));
    if (missing.length) addColumns.push({ title: name, missing, offset: current.length });
  }
  return { addTabs, addColumns };
}

export function normKey(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Row 1 headers + data rows → array of plain objects keyed by header text. */
export function rowsToObjects(values, idKey = "ID") {
  const rows = Array.isArray(values) ? values : [];
  if (rows.length < 2) return [];
  const headers = (rows[0] || []).map((h, i) => String(h ?? "").trim() || `Column${i + 1}`);
  const out = [];
  for (let index = 1; index < rows.length; index++) {
    const raw = rows[index];
    if (!Array.isArray(raw) || !raw.some(c => String(c ?? "").trim() !== "")) continue;
    // `__row` must be the REAL sheet row number (1-based, header = row 1).
    // Counting only the non-empty rows broke every edit and delete as soon as
    // the sheet contained one blank row: updates were written over a different
    // record and deletes removed the wrong row — silent data loss that looked
    // like "the database is broken again, recreate it".
    const obj = { __row: index + 1 };
    headers.forEach((h, i) => { obj[h] = raw[i] === undefined || raw[i] === null ? "" : String(raw[i]); });
    if (idKey && !obj.ID) obj.ID = "";
    out.push(obj);
  }
  return out;
}

/** Object → row values ordered by the tab's canonical headers. */
export function objectToRow(obj, headers) {
  const byNorm = new Map();
  for (const [k, v] of Object.entries(obj || {})) {
    if (k.startsWith("__")) continue;
    byNorm.set(normKey(k), v);
  }
  return headers.map(h => {
    const v = byNorm.get(normKey(h));
    if (v === undefined || v === null) return "";
    if (typeof v === "object") return JSON.stringify(v);
    return String(v);
  });
}

/** Case/space-insensitive header lookup with aliases. Returns trimmed string. */
export function pick(obj, ...aliases) {
  if (!obj) return "";
  const wanted = aliases.map(normKey);
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith("__")) continue;
    if (wanted.includes(normKey(k))) {
      const s = v === undefined || v === null ? "" : String(v).trim();
      if (s !== "") return s;
    }
  }
  return "";
}

export function pickNumber(obj, ...aliases) {
  const raw = pick(obj, ...aliases).replace(/[^0-9.-]/g, "");
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

export function pickBool(obj, ...aliases) {
  const raw = pick(obj, ...aliases).toLowerCase();
  return ["1", "true", "yes", "y", "on", "active", "published"].includes(raw);
}

export function pickJson(obj, ...aliases) {
  const raw = pick(obj, ...aliases);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

/** Column letter for a 0-based index (A..Z, AA..). */
export function columnLetter(index) {
  let n = index + 1, out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** A1-notation range for a whole tab (with quoting for spaces). */
export function tabRange(tab, from = "A", to = "Z") {
  return `'${String(tab).replace(/'/g, "''")}'!${from}:${to}`;
}

export function rowRange(tab, rowIndex, width = 40) {
  return `'${String(tab).replace(/'/g, "''")}'!A${rowIndex}:${columnLetter(Math.max(0, width - 1))}${rowIndex}`;
}

/** Validate a tab name the way Google Sheets does. */
export function isValidTabName(name) {
  const s = String(name || "");
  if (!s || s.length > 100 || s === "History") return false;
  // Google Sheets rejects [ ] * ? / \ : ' in tab names (backslash written via code to keep this line escape-free).
  const forbidden = new Set(["[", "]", "*", "?", "/", ":", String.fromCharCode(39), String.fromCharCode(92)]);
  for (const ch of s) if (forbidden.has(ch)) return false;
  return true;
}
