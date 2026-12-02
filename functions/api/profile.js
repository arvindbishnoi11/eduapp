import { withApi, studentProfile, studentStats, ensureStudentRecord, audit } from "../_lib/context.js";
import { badRequest } from "../_lib/http.js";
import {
  requireText, optionalText, cleanText, cleanMultiline, oneOf, toNumber
} from "../_lib/validate.js";

const EXAMS = ["JEE", "NEET"];
const LEVELS = ["Class 11", "Class 12", "Dropper"];
const LANGUAGES = ["English", "Hindi", "Hinglish", "Tamil", "Telugu", "Bengali", "Marathi", "Gujarati", "Kannada", "Malayalam", "Punjabi", "Other"];

/**
 * GET  /api/profile      → the signed-in student's profile
 * PUT  /api/profile      → save onboarding / profile edits (synced across devices)
 * POST /api/profile      → same as PUT (used by the onboarding wizard)
 */
const METHODS = ["GET", "PUT", "POST"];

export const onRequest = (request, env) => withApi(request, env, { methods: METHODS, limit: { limit: 60, window: 60_000 } }, async (ctx) => {
  const { method, principal, repo, body } = ctx;
  // withApi normally provisions the row before the handler runs. Retry here as
  // a defensive fallback so onboarding never fails on a first-login read race.
  let existing = await repo.findOneBy("Students", "ID", principal.uid);
  if (!existing) existing = await ensureStudentRecord(repo, principal);
  if (!existing) throw new Error("Could not initialize your student profile. Please retry once; if this continues, check the Students tab and service-account write access.");

  if (method === "GET") {
    return { profile: studentProfile(existing, principal), stats: studentStats(existing) };
  }

  const patch = parseProfile(body, existing);
  const record = await repo.put("Students", { ID: principal.uid, ...patch });
  await audit(repo, principal, "student.update", { targetType: "student", targetId: principal.uid, detail: { fields: Object.keys(patch) }, ip: ctx.ip });
  return { profile: studentProfile(record, principal), stats: studentStats(record), saved: true };
});

function parseProfile(body, existing) {
  const patch = {};
  const has = key => Object.prototype.hasOwnProperty.call(body || {}, key);

  if (has("name") || has("displayName")) {
    patch.Name = requireText(body.name ?? body.displayName, "Name", { min: 2, max: 60 });
  }
  if (has("exam")) {
    const raw = cleanText(body.exam, { max: 20 });
    patch.Exam = raw ? oneOf(raw, EXAMS, "Exam") : "";
  }
  if (has("level") || has("classLevel")) {
    const raw = cleanText(body.level ?? body.classLevel, { max: 20 });
    patch.Class = raw ? oneOf(raw, LEVELS, "Class") : "";
  }
  if (has("targetYear")) patch.TargetYear = body.targetYear ? String(toNumber(body.targetYear, "Target year", { min: 2020, max: 2100, integer: true })) : "";
  if (has("language")) {
    const raw = cleanText(body.language, { max: 30 });
    patch.Language = raw ? (LANGUAGES.includes(raw) ? raw : optionalText(raw, "Language", { max: 30 })) : "English";
  }
  if (has("dailyGoalMinutes")) {
    patch.DailyGoalMinutes = String(toNumber(body.dailyGoalMinutes, "Daily study target", { min: 5, max: 960, integer: true, fallback: 60 }));
  }
  if (has("goals")) patch.Goals = cleanMultiline(body.goals, { max: 500 });
  if (has("onboarded")) patch.Onboarded = body.onboarded ? "true" : "false";

  // Onboarding is only complete once the required choices exist.
  const merged = { ...existing, ...patch };
  patch.Onboarded = (merged.Exam && merged.Class && (merged.Name || "").trim().length >= 2) ? "true" : "false";
  if (!Object.keys(patch).length) throw badRequest("Nothing to update.", "VALIDATION");
  return patch;
}

export const onRequestGet = onRequest;
export const onRequestPut = onRequest;
export const onRequestPost = onRequest;
