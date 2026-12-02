import { test } from "node:test";
import assert from "node:assert/strict";
import { finalizeAttempt, attemptPayload, startAttempt, saveAnswers } from "../functions/_lib/testengine.js";
import { parseQuestion } from "../functions/_lib/scoring.js";

/** Minimal in-memory repository with the same surface the test engine uses. */
function memoryRepo(seed = {}) {
  const tabs = new Map(Object.entries(seed).map(([tab, rows]) => [tab, new Map(rows.map(r => [r.ID, { ...r }]))]));
  const repo = {
    tabs,
    async all(tab) { return [...(tabs.get(tab)?.values() || [])]; },
    async find(tab, id) { return tabs.get(tab)?.get(id) || null; },
    async findBy(tab, col, val) { return (await repo.all(tab)).filter(r => String(r[col] ?? "") === String(val)); },
    async findOneBy(tab, col, val) { return (await repo.findBy(tab, col, val))[0] || null; },
    async put(tab, row) {
      if (!tabs.has(tab)) tabs.set(tab, new Map());
      const id = row.ID || `id_${Math.random().toString(36).slice(2)}`;
      const saved = { ...row, ID: id };
      tabs.get(tab).set(id, saved);
      return saved;
    },
    async remove(tab, id) { tabs.get(tab)?.delete(id); },
    hasPending() { return false; },
    async flush() {}
  };
  return repo;
}

const questionRows = [
  { ID: "q1", TestId: "t1", Number: "1", Type: "single", Text: "2+2?", Options: '["3","4","5","6"]', Answer: "B", Marks: "4", NegativeMarks: "1", Subject: "Maths", Chapter: "Arithmetic" },
  { ID: "q2", TestId: "t1", Number: "2", Type: "single", Text: "Capital of France?", Options: '["Berlin","Paris","Rome","Madrid"]', Answer: "B", Marks: "4", NegativeMarks: "1", Subject: "GK", Chapter: "Europe" },
  { ID: "q3", TestId: "t1", Number: "3", Type: "integer", Text: "7 x 8?", Answer: "56", Marks: "4", NegativeMarks: "1", Subject: "Maths" }
];
const mockTest = { ID: "t1", "Test Name": "Mock 1", Duration: "60", "Negative Marking": "true", Status: "published" };
const principal = { uid: "u1", email: "student@example.com" };

test("attempt payload never exposes correct answers", async () => {
  const repo = memoryRepo({ Attempts: [] });
  const questions = questionRows.map(parseQuestion);
  const { attempt } = await startAttempt(repo, principal, mockTest, questions);
  const payload = attemptPayload(attempt, questions, mockTest);
  assert.equal(payload.questions.length, 3);
  for (const q of payload.questions) {
    assert.equal("answer" in q, false);
    assert.equal("correct" in q, false);
  }
  assert.equal(payload.negativeMarking, true);
  assert.equal(payload.timeLeftSec > 0, true);
});

test("submission grades server-side, writes a legacy Results row and never invents a rank below the threshold", async () => {
  const repo = memoryRepo({
    Students: [{ ID: "u1", Email: principal.email, TestsAttempted: "0", BestScore: "0", Achievements: "[]" }],
    Attempts: [{ ID: "other1", TestId: "t1", StudentUid: "u2", Status: "submitted", Score: "6" }]
  });
  const questions = questionRows.map(parseQuestion);
  const { attempt } = await startAttempt(repo, principal, mockTest, questions);
  await saveAnswers(repo, attempt, { q1: "B", q2: "A", q3: 56 }, 120);

  const fresh = await repo.find("Attempts", attempt.ID);
  const result = await finalizeAttempt(repo, principal, fresh, mockTest, questions);

  // +4 (q1) −1 (q2 wrong) +4 (q3) = 7 of 12
  assert.equal(result.scored.total, 7);
  assert.equal(result.scored.maxMarks, 12);
  assert.equal(result.scored.correct, 2);
  assert.equal(result.scored.incorrect, 1);
  assert.equal(result.scored.unattempted, 0);
  assert.equal(result.ranking.rank, null, "only one comparable attempt → no fabricated rank");
  assert.ok(result.ranking.reason);

  const results = await repo.all("Results");
  assert.equal(results.length, 1, "a legacy-compatible Results row is written");
  assert.equal(results[0].Email, principal.email);
  assert.equal(results[0]["Test Name"], "Mock 1");
  assert.equal(results[0].Score, "7");
  assert.equal(results[0]["Total Marks"], "12");
  assert.equal(results[0].Rank, "");
  assert.equal(results[0].AttemptId, attempt.ID);
  assert.ok(results[0].ID.startsWith("res"));

  const student = await repo.findOneBy("Students", "ID", "u1");
  assert.equal(student.TestsAttempted, "1");
  assert.equal(Number(student.BestScore) > 0, true);

  // Submitting twice is idempotent.
  const again = await finalizeAttempt(repo, principal, await repo.find("Attempts", attempt.ID), mockTest, questions);
  assert.equal(again.alreadySubmitted, true);
  assert.equal((await repo.all("Results")).length, 1);
});

test("a rank is published only once enough comparable attempts exist", async () => {
  const others = [2, 9, 6, 8, 11, 4].map((score, i) => ({ ID: `o${i}`, TestId: "t1", StudentUid: `u${i + 2}`, Status: "submitted", Score: String(score) }));
  const repo = memoryRepo({
    Students: [{ ID: "u1", Email: principal.email, TestsAttempted: "0", BestScore: "0", Achievements: "[]" }],
    Attempts: others,
    Tests: [{ ...mockTest, "Max Marks": "100" }]
  });
  const questions = questionRows.map(parseQuestion);
  const { attempt } = await startAttempt(repo, principal, mockTest, questions);
  await saveAnswers(repo, attempt, { q1: "B", q2: "B", q3: 56 }, 60);
  const result = await finalizeAttempt(repo, principal, await repo.find("Attempts", attempt.ID), mockTest, questions);
  // A perfect 12/12 ranks first among the submitted attempts.
  assert.equal(result.ranking.rank, 1);
  assert.equal(result.ranking.totalAttempts, 7);
  assert.equal((await repo.all("Results"))[0].Rank, "1");
});

test("negative marking can be switched off per test", async () => {
  const repo = memoryRepo({
    Students: [{ ID: "u1", Email: principal.email, TestsAttempted: "0", BestScore: "0", Achievements: "[]" }],
    Attempts: []
  });
  const questions = questionRows.map(parseQuestion);
  const noNegative = { ...mockTest, "Negative Marking": "false" };
  const { attempt } = await startAttempt(repo, principal, noNegative, questions);
  await saveAnswers(repo, attempt, { q1: "B", q2: "A" }, 30);
  const result = await finalizeAttempt(repo, principal, await repo.find("Attempts", attempt.ID), noNegative, questions);
  assert.equal(result.scored.total, 4, "wrong answer costs nothing when negative marking is off");
  assert.equal(result.scored.incorrect, 1);
});
