/**
 * Test engine helpers: starting, resuming, autosaving, expiring and submitting
 * attempts. Scoring always happens here, never in the browser.
 */
import { badRequest, notFound, forbidden } from "./http.js";
import { parseQuestion, scoreAttempt, computeRanking, publicQuestion, testStatus } from "./scoring.js";
import { newId } from "./validate.js";
import { buildAccess, studentCanSeeBatch } from "./resources.js";

export async function loadQuestions(repo, testId) {
  const rows = await repo.findBy("Questions", "TestId", testId);
  const questions = rows
    .map((row, i) => parseQuestion(row, i))
    .filter(Boolean)
    .sort((a, b) => a.number - b.number)
    .map((q, i) => ({ ...q, number: i + 1 }));
  return questions;
}

/** May this student take this test at all? */
export async function assertCanTake(repo, principal, test) {
  if (!test) throw notFound("Test not found.");
  if (String(test.Status || "").toLowerCase() !== "published") throw notFound("Test not found.");
  const access = await buildAccess(repo, principal);
  const status = testStatus(test);
  if (status === "upcoming") throw badRequest("This test has not started yet.", "TEST_NOT_STARTED");
  if (status === "closed") throw badRequest("This test is no longer accepting attempts.", "TEST_CLOSED");
  if (test["Access Code"] && !access.redeemedTest(test.ID)) {
    throw badRequest("This test needs an access code. Enter it on the Tests page first.", "TEST_CODE_REQUIRED");
  }
  if (String(test.Visibility || "all").toLowerCase() === "batch" && test.BatchId) {
    if (!access.enrolled(test.BatchId)) throw forbidden("You are not enrolled in the batch this test belongs to.", "TEST_BATCH_ONLY");
  }
  if (test.BatchId) {
    const batch = await repo.find("Batches", test.BatchId);
    if (batch && !studentCanSeeBatch(batch, access)) throw forbidden("You do not have access to this test.", "TEST_BATCH_ONLY");
  }
  return access;
}

export async function getAttempt(repo, attemptId) {
  const attempt = await repo.find("Attempts", attemptId);
  if (!attempt) throw notFound("Attempt not found.");
  return attempt;
}

export function attemptDeadline(attempt, test) {
  const started = new Date(attempt.StartedAt).getTime();
  const minutes = Number(test.Duration) || Number(attempt.DurationMin) || 60;
  return started + minutes * 60_000;
}

/** Create or resume the student's single open attempt for a test. */
export async function startAttempt(repo, principal, test, questions) {
  const existing = (await repo.findBy("Attempts", "StudentUid", principal.uid)).find(a => a.TestId === test.ID);
  if (existing) {
    if (String(existing.Status) === "submitted") return { attempt: existing, resumed: false, alreadySubmitted: true };
    return { attempt: existing, resumed: true };
  }
  if (!questions.length) throw badRequest("This test has no questions yet. Ask your teacher to add them.", "TEST_EMPTY");
  const now = new Date().toISOString();
  const attempt = await repo.put("Attempts", {
    ID: newId("att"),
    TestId: test.ID,
    TestTitle: test["Test Name"] || "",
    StudentUid: principal.uid,
    StudentEmail: principal.email,
    StudentName: principal.displayName || principal.email,
    StartedAt: now,
    SubmittedAt: "",
    Answers: "{}",
    Status: "in_progress",
    Released: test["Result At"] ? "false" : "true",
    TimeSpentSec: "0"
  });
  return { attempt, resumed: false };
}

/** Autosave answers. Answers are stored server-side; the client keeps only its view. */
export async function saveAnswers(repo, attempt, answers, timeSpentSec) {
  const current = parseJson(attempt.Answers, {});
  const merged = { ...current };
  for (const [qid, value] of Object.entries(answers || {})) {
    if (value === null || value === undefined || value === "") { delete merged[qid]; continue; }
    merged[qid] = normaliseClientAnswer(value);
  }
  return repo.put("Attempts", {
    ...attempt,
    Answers: JSON.stringify(merged),
    TimeSpentSec: String(Math.max(Number(attempt.TimeSpentSec) || 0, Number(timeSpentSec) || 0))
  });
}

function normaliseClientAnswer(value) {
  if (typeof value === "string") return value.slice(0, 2000);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.slice(0, 8).map(v => normaliseClientAnswer(v));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 20)) out[String(k).slice(0, 20)] = normaliseClientAnswer(v);
    return out;
  }
  return String(value).slice(0, 2000);
}

function parseJson(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch { return fallback; }
}

/**
 * Grade and persist an attempt. Also refreshes aggregate student stats and
 * computes rank/percentile across comparable attempts only.
 */
export async function finalizeAttempt(repo, principal, attempt, test, questions, { auto = false } = {}) {
  if (String(attempt.Status) === "submitted") return { attempt, alreadySubmitted: true };
  const answers = parseJson(attempt.Answers, {});
  const scored = scoreAttempt(questions, answers, { negativeMarking: String(test["Negative Marking"] ?? "true").toLowerCase() !== "false" });

  const others = (await repo.findBy("Attempts", "TestId", test.ID))
    .filter(a => a.StudentUid !== principal.uid && String(a.Status) === "submitted" && a.Score !== "");
  const ranking = computeRanking(scored, others.map(a => Number(a.Score)));

  const released = test["Result At"] ? new Date(test["Result At"]).getTime() <= Date.now() : true;
  const submittedAt = new Date().toISOString();
  const saved = await repo.put("Attempts", {
    ...attempt,
    Status: "submitted",
    SubmittedAt: submittedAt,
    Score: String(scored.total),
    MaxMarks: String(scored.maxMarks),
    Percentage: String(scored.percentage),
    Accuracy: String(scored.accuracy),
    Rank: ranking.rank === null ? "null" : String(ranking.rank),
    Percentile: ranking.percentile === null ? "null" : String(ranking.percentile),
    Correct: String(scored.correct),
    Incorrect: String(scored.incorrect),
    Unattempted: String(scored.unattempted),
    SubjectSummary: JSON.stringify(scored.perSubject),
    ChapterSummary: JSON.stringify(scored.perChapter),
    Detail: JSON.stringify(scored.details.map(d => ({
      questionId: d.questionId, number: d.number, type: d.type, subject: d.subject, chapter: d.chapter,
      attempted: d.attempted, correct: d.correct, partial: d.partial, marks: d.marks, negative: d.negative,
      awarded: d.awarded, maxMarks: questions.find(q => q.id === d.questionId)?.marks ?? 0,
      correctAnswer: questions.find(q => q.id === d.questionId)?.answer ?? null,
      explanation: questions.find(q => q.id === d.questionId)?.explanation ?? "",
      solution: questions.find(q => q.id === d.questionId)?.solution ?? ""
    }))),
    Released: released ? "true" : "false"
  });

  // Legacy-compatible mirror row so the original `Results` tab (and anything
  // reading it) keeps working. Columns are the legacy headers + ID/AttemptId.
  await repo.put("Results", {
    Email: principal.email || "",
    "Test Name": test["Test Name"] || test.Title || "Test",
    Date: submittedAt.slice(0, 10),
    Score: String(scored.total),
    "Total Marks": String(scored.maxMarks),
    Percentage: String(scored.percentage),
    Rank: ranking.rank === null ? "" : String(ranking.rank),
    ID: newId("res"),
    AttemptId: saved.ID
  });

  // Aggregate stats on the student record.
  const student = await repo.findOneBy("Students", "ID", principal.uid);
  if (student) {
    const best = Number(student.BestScore) || 0;
    await repo.put("Students", {
      ...student,
      TestsAttempted: String((Number(student.TestsAttempted) || 0) + 1),
      BestScore: String(Math.max(best, scored.percentage))
    });
    if (scored.percentage >= 100) {
      const earned = parseJson(student.Achievements, []);
      if (!earned.includes("perfect_score")) {
        const updated = await repo.findOneBy("Students", "ID", principal.uid);
        await repo.put("Students", { ...updated, Achievements: JSON.stringify([...earned, "perfect_score"]) });
      }
    }
  }

  return {
    attempt: saved,
    scored,
    ranking: { rank: ranking.rank, percentile: ranking.percentile, totalAttempts: ranking.totalAttempts, reason: ranking.reason },
    released,
    auto
  };
}

/** Student-safe payload for an in-progress attempt (answers are the student's own). */
export function attemptPayload(attempt, questions, test) {
  const answers = parseJson(attempt.Answers, {});
  const deadline = attemptDeadline(attempt, test);
  return {
    attemptId: attempt.ID,
    testId: test.ID,
    title: test["Test Name"] || "",
    instructions: test.Instructions || "",
    durationMin: Number(test.Duration) || 60,
    negativeMarking: String(test["Negative Marking"] ?? "true").toLowerCase() !== "false",
    startedAt: attempt.StartedAt,
    deadline,
    timeLeftSec: Math.max(0, Math.round((deadline - Date.now()) / 1000)),
    submitted: String(attempt.Status) === "submitted",
    answers,
    timeSpentSec: Number(attempt.TimeSpentSec) || 0,
    questions: questions.map(q => publicQuestion(q))
  };
}

export { parseQuestion, scoreAttempt, testStatus };
