import { withApi, audit } from "../../_lib/context.js";
import { badRequest, forbidden } from "../../_lib/http.js";
import { cleanText } from "../../_lib/validate.js";
import { loadQuestions, getAttempt, finalizeAttempt, attemptDeadline } from "../../_lib/testengine.js";
import { publicAttempt } from "../../_lib/serialize.js";
import { LIMITS } from "../../_lib/ratelimit.js";

/**
 * POST /api/tests/submit { attemptId, answers? }
 * Grades server-side and returns only what the result-release policy allows.
 */
export const onRequestPost = (request, env) =>
  withApi(request, env, { methods: ["POST"], limit: LIMITS.test }, async (ctx) => {
    const { repo, principal, body } = ctx;
    const attemptId = cleanText(body.attemptId, { max: 64 });
    if (!attemptId) throw badRequest("attemptId is required.", "VALIDATION");
    const attempt = await getAttempt(repo, attemptId);
    if (attempt.StudentUid !== principal.uid) throw forbidden("This attempt belongs to another student.", "FORBIDDEN");
    if (String(attempt.Status) === "submitted") {
      return { alreadySubmitted: true, result: publicAttempt(attempt, { includeDetail: String(attempt.Released) !== "false" }) };
    }
    const test = await repo.find("Tests", attempt.TestId);
    const questions = await loadQuestions(repo, attempt.TestId);
    const deadline = attemptDeadline(attempt, test || {});
    const auto = Date.now() > deadline;

    if (body.answers && typeof body.answers === "object") {
      const { saveAnswers } = await import("../../_lib/testengine.js");
      await saveAnswers(repo, attempt, body.answers, body.timeSpentSec);
    }
    const fresh = await getAttempt(repo, attemptId);
    const result = await finalizeAttempt(repo, principal, fresh, test, questions, { auto });
    await audit(repo, principal, "test.submit", { targetType: "test", targetId: attempt.TestId, detail: { score: result.scored.total, auto }, ip: ctx.ip });

    return {
      result: publicAttempt(result.attempt, { includeDetail: result.released }),
      scoring: result.released ? result.scored : null,
      ranking: result.ranking,
      released: result.released,
      auto
    };
  });
