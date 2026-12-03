/**
 * Request context: the single entry point every API route uses.
 * It performs, in order: method check → rate limit → Firebase token verification
 * → principal/RBAC resolution → repository + schema bootstrap → handler → flush.
 */
import { getConfig } from "./env.js";
import { HttpError } from "./http.js";
import { json, methodNotAllowed, readJsonBody, bearerToken, errorResponse, tooMany, forbidden } from "./http.js";
import { verifyFirebaseIdToken } from "./auth.js";
import { googleAccessToken, createSheetsClient } from "./sheets.js";
import { Repo } from "./repo.js";
import { buildPrincipal, requirePermission } from "./rbac.js";
import { consume, LIMITS } from "./ratelimit.js";
import { audit } from "./audit.js";
import { cleanText } from "./validate.js";

export function clientIp(request) {
  return (request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
}

/**
 * @param {Request} request
 * @param {object} env
 * @param {object} options { auth, permission, methods, limit, public }
 * @param {(ctx) => Promise<Response|object>} handler
 */
export async function withApi(first, second, third, fourth) {
  // Cloudflare Pages passes a single `context` object ({ request, env, params });
  // route modules may also call with (request, env, options, handler). Accept both.
  let request, env, options, handler;
  const isContext = first && typeof first === "object" && first.request && !first.headers;
  if (isContext) {
    request = first.request;
    env = first.env || second || {};
    if (typeof fourth === "function") { options = third || {}; handler = fourth; }
    else { options = second || {}; handler = third; }
    if (first.params && (!options.params || !Object.keys(options.params).length)) options = { ...options, params: first.params };
  } else {
    request = first; env = second || {}; options = third || {}; handler = fourth;
  }
  const method = request.method.toUpperCase();
  const allowed = options.methods || ["GET"];
  try {
    if (!allowed.includes(method)) return methodNotAllowed(allowed);
    const cfg = getConfig(env);
    const url = new URL(request.url);
    const ip = clientIp(request);
    const budget = options.limit || (method === "GET" ? LIMITS.read : LIMITS.write);
    const bucketKey = `${url.pathname}:${ip}`;
    consume(bucketKey, budget.limit, budget.window, tooMany);

    let principal = null;
    if (options.auth !== false) {
      const idToken = bearerToken(request);
      const firebaseUser = await verifyFirebaseIdToken(idToken, cfg.firebaseApiKey);
      if (firebaseUser.disabled) throw forbidden("This account has been disabled. Contact support.", "ACCOUNT_DISABLED");
      // Configuration is checked only after identity is proven, so a missing
      // secret can never mask an authentication failure (401 must win over 503).
      if (cfg.sheetJsonError) {
        throw new HttpError(503, "SHEETS_NOT_CONFIGURED", "Google Sheets is not connected. Add the complete service-account JSON as the SHEET_JSON Production secret in Cloudflare Pages, then redeploy.");
      }
      const token = await googleAccessToken(cfg.sheetJson); // throws a clear error when SHEET_JSON is unset
      const client = createSheetsClient(token, cfg.sheetId);
      const repo = new Repo(client, cfg.sheetId);
      // Reads do not need schema discovery. Repo.flush() initializes/repairs
      // headers lazily only when a request actually writes data. This avoids
      // a metadata call plus many header reads on every cold-start GET.

      const adminRecord = await findAdminRecord(repo, firebaseUser.email);
      principal = buildPrincipal({ uid: firebaseUser.uid, email: firebaseUser.email, displayName: firebaseUser.displayName, adminRecord });
      principal.firebase = firebaseUser;

      if (principal.superAdmin && !adminRecord) {
        // Server-side bootstrap of the permanent Super Admin. Never triggered by signup.
        await repo.put("Admins", {
          ID: firebaseUser.uid, Email: cfg.superAdminEmail, Name: firebaseUser.displayName || cfg.superAdminEmail.split("@")[0],
          Role: "super_admin", Status: "active", Permissions: "ALL", CreatedBy: "system",
          Notes: "Permanent Super Admin provisioned server side."
        });
        principal.role = "super_admin";
      }
      if (adminRecord && String(adminRecord.Status).toLowerCase() === "suspended" && !principal.superAdmin) {
        throw forbidden("Your admin account is suspended. Contact the Super Admin.", "ADMIN_SUSPENDED");
      }
      // Student row provisioning belongs to /api/session and /api/profile only.
      // Doing a Students lookup on every content request adds needless Sheets I/O.

      if (options.permission) {
        const check = requirePermission(principal, options.permission);
        if (!check.ok) {
          const message = check.reason === "NOT_ADMIN" ? "Administrator access required." :
            check.reason === "SUSPENDED" ? "Your admin account is suspended." :
              `Missing permission: ${check.permission}`;
          throw forbidden(message, check.reason);
        }
      }

      const body = method === "GET" || method === "HEAD" ? {} : await readJsonBody(request);
      const ctx = { request, env, cfg, url, method, ip, principal, repo, body, query: url.searchParams, params: options.params || {} };
      const result = await handler(ctx);
      if (repo.hasPending()) await repo.flush();
      if (result instanceof Response) return result;
      return json({ ok: true, ...(result || {}) });
    }

    // Unauthenticated route.
    const body = method === "GET" ? {} : await readJsonBody(request);
    const ctx = { request, env, cfg, url, method, ip, principal: null, repo: null, body, query: url.searchParams, params: options.params || {} };
    const result = await handler(ctx);
    if (result instanceof Response) return result;
    return json({ ok: true, ...(result || {}) });
  } catch (error) {
    return errorResponse(error);
  }
}

async function findAdminRecord(repo, email) {
  let rows = [];
  try {
    rows = await repo.all("Admins");
  } catch (error) {
    // An unreadable Admins tab must not take the whole API down: the Super Admin
    // is a server-side constant, so administrators can still sign in and fix the
    // sheet. Everyone else is simply treated as a non-admin.
    console.error("Admins lookup failed", { message: error.message });
    rows = [];
  }
  return rows.find(r => String(r.Email || "").trim().toLowerCase() === String(email || "").toLowerCase()) || null;
}

/** Create the student row on first sign-in so dashboards have real data. */
export async function ensureStudentRecord(repo, principal) {
  if (!principal?.uid) return null;
  const existing = await repo.findOneBy("Students", "ID", principal.uid);
  if (existing) {
    // Repair legacy rows where exam/class/name were saved but the completion
    // flag was left blank or false by an older onboarding flow.
    const complete = Boolean(
      String(existing.Name || principal.displayName || "").trim().length >= 2 &&
      String(existing.Exam || "").trim() &&
      String(existing.Class || "").trim()
    );
    if (complete && String(existing.Onboarded || "").toLowerCase() !== "true") {
      const repaired = await repo.put("Students", { ID: principal.uid, Onboarded: "true" });
      await repo.flush();
      return repaired;
    }
    return existing;
  }
  const now = new Date().toISOString();
  const record = await repo.put("Students", {
    ID: principal.uid,
    Email: principal.email,
    Name: principal.displayName || principal.email.split("@")[0],
    Exam: "", Class: "", TargetYear: "", Language: "English", DailyGoalMinutes: "60", Goals: "",
    Status: "active", Onboarded: "false",
    CreatedAt: now, UpdatedAt: now, LastActiveDate: now.slice(0, 10),
    TotalXP: "0", Level: "1", Streak: "0", StudyMinutes: "0", CompletedLectures: "0",
    TestsAttempted: "0", BestScore: "0", Achievements: "[]", Role: "student"
  });
  // The profile/session handlers read Students again in this same request.
  // Repo writes are buffered, so flush the first-time row before returning;
  // otherwise the immediate read incorrectly reports "Student profile not found".
  await repo.flush();
  return record;
}

export function studentProfile(row, principal) {
  const source = row || {};
  return {
    uid: principal.uid,
    email: principal.email,
    name: cleanText(source.Name || principal.displayName || principal.email.split("@")[0], { max: 60 }) || "Student",
    exam: cleanText(source.Exam, { max: 20 }),
    level: cleanText(source.Class, { max: 20 }),
    targetYear: cleanText(source.TargetYear, { max: 10 }),
    language: cleanText(source.Language, { max: 30 }) || "English",
    dailyGoalMinutes: Number(source.DailyGoalMinutes) || 60,
    goals: cleanText(source.Goals, { max: 500 }),
    // Required saved fields are authoritative; older rows may have a stale
    // Onboarded flag even though the student completed the required choices.
    onboarded: Boolean(
      cleanText(source.Name || principal.displayName || "", { max: 60 }).trim().length >= 2 &&
      cleanText(source.Exam, { max: 20 }) &&
      cleanText(source.Class, { max: 20 })
    ),
    status: String(source.Status || "active").toLowerCase(),
    createdAt: source.CreatedAt || "",
    role: principal.role,
    isAdmin: principal.isAdmin,
    superAdmin: principal.superAdmin,
    permissions: principal.permissions
  };
}

/** Student-facing aggregates used by the dashboard, profile and leaderboard. */
export function studentStats(row) {
  const source = row || {};
  return {
    totalXp: Number(source.TotalXP) || 0,
    level: Number(source.Level) || 1,
    streak: Number(source.Streak) || 0,
    studyMinutes: Number(source.StudyMinutes) || 0,
    completedLectures: Number(source.CompletedLectures) || 0,
    testsAttempted: Number(source.TestsAttempted) || 0,
    bestScore: Number(source.BestScore) || 0,
    achievements: safeJsonArray(source.Achievements),
    lastActiveDate: source.LastActiveDate || ""
  };
}

function safeJsonArray(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}

export { audit };
