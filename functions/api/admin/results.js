import { withApi, audit } from "../../_lib/context.js";
import { can } from "../../_lib/rbac.js";
import { forbidden, notFound } from "../../_lib/http.js";
import { cleanText, toBool } from "../../_lib/validate.js";
import { publicAttempt } from "../../_lib/serialize.js";
import { parseQuestion } from "../../_lib/scoring.js";

/**
 * /api/admin/results
 *   GET  ?testId=&studentUid=&search=&released=   all attempts across students
 *   PUT  { id, released }                         publish or hold a result
 *
 * Correct answers and per-question detail stay server-side until the result is
 * released, even for admins browsing the list.
 */
export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"] }, async (ctx) => {
    const { repo, principal, query } = ctx;
    if (!can(principal, "tests.results") && !can(principal, "tests.attempts")) {
      throw forbidden("You need permission to view test attempts.", "FORBIDDEN");
    }
    const singleId = cleanText(query.get("id"), { max: 64 });
    if (singleId) {
      const row = await repo.find("Attempts", singleId);
      if (!row) throw notFound("Attempt not found.");
      const test = await repo.find("Tests", row.TestId);
      const questions = test ? (await repo.findBy("Questions", "TestId", test.ID)).map(q => parseQuestion(q)) : [];
      const item = publicAttempt(row, { includeDetail: can(principal, "tests.results") });
      if (can(principal, "tests.results")) {
        item.review = buildReview(item, questions);
      }
      return { item };
    }
    const testId = cleanText(query.get("testId"), { max: 64 });
    const studentUid = cleanText(query.get("studentUid"), { max: 64 });
    const search = cleanText(query.get("search"), { max: 120 }).toLowerCase();
    let rows = await repo.all("Attempts");
    if (testId) rows = rows.filter(r => r.TestId === testId);
    if (studentUid) rows = rows.filter(r => r.StudentUid === studentUid);
    if (search) rows = rows.filter(r => [r.StudentName, r.StudentEmail, r.TestTitle].join(" ").toLowerCase().includes(search));
    rows.sort((a, b) => String(b.SubmittedAt || b.StartedAt).localeCompare(String(a.SubmittedAt || a.StartedAt)));
    return {
      items: rows.map(r => publicAttempt(r)),
      total: rows.length,
      includeDetail: can(principal, "tests.results")
    };
  });

export const onRequestPut = (request, env) =>
  withApi(request, env, { methods: ["PUT"] }, async (ctx) => {
    const { repo, principal, body } = ctx;
    if (!can(principal, "tests.results")) throw forbidden("You need the 'Manage results' permission.", "FORBIDDEN");
    const id = cleanText(body.id, { max: 64 });
    const row = await repo.find("Attempts", id);
    if (!row) throw notFound("Attempt not found.");
    const released = toBool(body.released, true);
    const saved = await repo.put("Attempts", { ...row, Released: released ? "true" : "false" });
    await audit(repo, principal, "result.release", { targetType: "attempt", targetId: id, detail: { released }, ip: ctx.ip });
    return { item: publicAttempt(saved) };
  });

/**
 * Per-question review for admins, built from the grading detail stored at
 * submission time (authoritative) plus the student's saved answers.
 */
function buildReview(attempt, questions) {
  const detail = attempt.detail;
  const stored = Array.isArray(detail) ? detail : Array.isArray(detail?.results) ? detail.results : [];
  const byQuestion = new Map(stored.map(entry => [entry.questionId, entry]));
  const answers = attempt.answers && typeof attempt.answers === "object" ? attempt.answers : {};
  return questions.map((q, index) => {
    const entry = byQuestion.get(q.id) || stored[index] || null;
    const studentAnswer = answers[q.id] ?? null;
    const verdict = entry
      ? (entry.correct ? (entry.partial ? "partial" : "correct") : entry.attempted ? "incorrect" : "skipped")
      : (studentAnswer === null || studentAnswer === undefined ? "skipped" : null);
    return {
      id: q.id, number: q.number || index + 1, type: q.type, text: q.text, options: q.options,
      studentAnswer, correctAnswer: entry?.correctAnswer ?? q.answer ?? null,
      explanation: entry?.explanation || entry?.solution || q.explanation || q.solution || "",
      marks: entry?.maxMarks ?? q.marks, negativeMarks: q.negative,
      verdict, marksAwarded: entry && entry.awarded !== undefined ? Number(entry.awarded) : null
    };
  });
}
