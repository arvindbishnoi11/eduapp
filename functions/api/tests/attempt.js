import { withApi, audit } from "../../_lib/context.js";
import { badRequest } from "../../_lib/http.js";
import { cleanText } from "../../_lib/validate.js";
import { LIMITS } from "../../_lib/ratelimit.js";
import {
  loadQuestions, assertCanTake, startAttempt, getAttempt, saveAnswers,
  attemptPayload, attemptDeadline, finalizeAttempt
} from "../../_lib/testengine.js";
import { publicAttempt } from "../../_lib/serialize.js";

/**
 * POST /api/tests/attempt            { testId }                → start or resume
 * GET  /api/tests/attempt?attemptId=                            → resume state
 * PUT  /api/tests/attempt            { attemptId, answers }    → autosave
 *
 * Correct answers are never sent to the client before the result is released.
 */
const handle = (request, env) =>
  withApi(request, env, { methods: ["GET", "POST", "PUT"], limit: LIMITS.test }, async (ctx) => {
    const { method, repo, principal, body, query } = ctx;

    if (method === "POST") {
      const testId = cleanText(body.testId, { max: 64 });
      if (!testId) throw badRequest("testId is required.", "VALIDATION");
      const test = await repo.find("Tests", testId);
      await assertCanTake(repo, principal, test);
      const questions = await loadQuestions(repo, testId);
      const { attempt, resumed, alreadySubmitted } = await startAttempt(repo, principal, test, questions);
      if (alreadySubmitted) {
        return { alreadySubmitted: true, result: publicAttempt(attempt), payload: null };
      }
      if (!resumed) {
        await audit(repo, principal, "test.start", { targetType: "test", targetId: testId, ip: ctx.ip });
      }
      return { resumed, payload: attemptPayload(attempt, questions, test) };
    }

    if (method === "PUT") {
      const attemptId = cleanText(body.attemptId, { max: 64 });
      const attempt = await getAttempt(repo, attemptId);
      if (attempt.StudentUid !== principal.uid) return { ok: true, ignored: true };
      if (String(attempt.Status) === "submitted") return { ok: true, submitted: true };
      const test = await repo.find("Tests", attempt.TestId);
      const deadline = attemptDeadline(attempt, test || {});
      if (Date.now() > deadline) {
        const questions = await loadQuestions(repo, attempt.TestId);
        const result = await finalizeAttempt(repo, principal, attempt, test, questions, { auto: true });
        return { expired: true, submitted: true, result: publicAttempt(result.attempt), scoring: result.scored };
      }
      const saved = await saveAnswers(repo, attempt, body.answers || {}, body.timeSpentSec);
      return { saved: true, answers: JSON.parse(saved.Answers || "{}"), timeLeftSec: Math.max(0, Math.round((deadline - Date.now()) / 1000)) };
    }

    // GET — resume
    const attemptId = cleanText(query.get("attemptId") || body.attemptId, { max: 64 });
    const attempt = await getAttempt(repo, attemptId);
    if (attempt.StudentUid !== principal.uid) return { forbidden: true };
    const test = await repo.find("Tests", attempt.TestId);
    const questions = await loadQuestions(repo, attempt.TestId);
    if (String(attempt.Status) === "submitted") {
      return { payload: null, result: publicAttempt(attempt, { includeDetail: String(attempt.Released) !== "false" }) };
    }
    const deadline = attemptDeadline(attempt, test || {});
    if (Date.now() > deadline) {
      const result = await finalizeAttempt(repo, principal, attempt, test, questions, { auto: true });
      return { expired: true, payload: null, result: publicAttempt(result.attempt) };
    }
    return { payload: attemptPayload(attempt, questions, test) };
  });

export const onRequestGet = handle;
export const onRequestPost = handle;
export const onRequestPut = handle;
