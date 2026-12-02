import test from "node:test";
import assert from "node:assert/strict";
import {
  parseQuestion, gradeQuestion, scoreAttempt, computeRanking, keyOf,
  parseBulkQuestions, testStatus, MIN_ATTEMPTS_FOR_RANK, publicQuestion, QUESTION_TYPES
} from "../functions/_lib/scoring.js";

const OPTIONS = JSON.stringify([{ key: "A", text: "Alpha" }, { key: "B", text: "Beta" }, { key: "C", text: "Gamma" }, { key: "D", text: "Delta" }]);

function q(overrides = {}) {
  return parseQuestion({
    ID: overrides.ID || "q1", Type: "single", Text: "Which one?", Options: OPTIONS,
    Answer: "B", Marks: 4, NegativeMarks: 1, Subject: "Physics", Chapter: "Kinematics", ...overrides
  });
}

test("all seven question types are supported", () => {
  assert.deepEqual(QUESTION_TYPES.map(t => t.id), ["single", "multiple", "numerical", "integer", "truefalse", "assertion", "match"]);
});

test("single correct MCQ grading applies negative marking", () => {
  const question = q();
  assert.equal(gradeQuestion(question, "B").correct, true);
  assert.equal(gradeQuestion(question, "B").marks, 4);
  assert.equal(gradeQuestion(question, "C").correct, false);
  assert.equal(gradeQuestion(question, "C").negative, 1);
  assert.equal(gradeQuestion(question, null).attempted, false);
  assert.equal(gradeQuestion(question, "").attempted, false);
  assert.equal(gradeQuestion(question, "Beta").correct, true, "option text is accepted too");
});

test("multiple correct MCQ gives partial credit for subsets", () => {
  const question = q({ Type: "multiple", Answer: "A,C" });
  assert.equal(gradeQuestion(question, "A,C").correct, true);
  assert.equal(gradeQuestion(question, ["A", "C"]).marks, 4);
  const partial = gradeQuestion(question, "A");
  assert.equal(partial.partial, true);
  assert.equal(partial.marks, 2);
  assert.equal(partial.negative, 0, "no negative marking for a correct subset");
  const wrong = gradeQuestion(question, "A,D");
  assert.equal(wrong.correct, false);
  assert.equal(wrong.negative, 1);
});

test("numerical and integer answers", () => {
  const numerical = q({ Type: "numerical", Answer: "9.8", Options: "" });
  assert.equal(gradeQuestion(numerical, "9.8").correct, true);
  assert.equal(gradeQuestion(numerical, 9.81).correct, true, "0.5% tolerance");
  assert.equal(gradeQuestion(numerical, "12").correct, false);
  const integer = q({ Type: "integer", Answer: "42", Options: "" });
  assert.equal(gradeQuestion(integer, "42.4").correct, true, "integers are rounded");
  assert.equal(gradeQuestion(integer, "43").correct, false);
});

test("true/false, assertion-reason and match questions", () => {
  const tf = q({ Type: "truefalse", Answer: "true", Options: '[{"key":"A","text":"True"},{"key":"B","text":"False"}]' });
  assert.equal(gradeQuestion(tf, "true").correct, true);
  assert.equal(gradeQuestion(tf, "false").correct, false);
  const ar = q({ Type: "assertion", Answer: "A" });
  assert.equal(gradeQuestion(ar, "A").correct, true);
  const match = q({ Type: "match", Answer: "A-1,B-2" });
  assert.equal(gradeQuestion(match, "A-1,B-2").correct, true);
  assert.equal(gradeQuestion(match, "A-2,B-1").correct, false);
});

test("keyOf resolves option keys, digits and full text", () => {
  const options = [{ key: "A", text: "Alpha" }, { key: "B", text: "Beta" }];
  assert.equal(keyOf("A", options), "A");
  assert.equal(keyOf("a", options), "A");
  assert.equal(keyOf("1", options), "1".toUpperCase().slice(0, 1), "unknown digits fall back to the raw letter");
  assert.equal(keyOf("Beta", options), "B");
  assert.equal(keyOf("", options), "");
});

test("scoreAttempt aggregates marks, accuracy and subject breakdowns", () => {
  const questions = [
    q({ ID: "q1", Answer: "B", Subject: "Physics", Chapter: "Kinematics" }),
    q({ ID: "q2", Answer: "A", Subject: "Physics", Chapter: "Laws of Motion" }),
    q({ ID: "q3", Answer: "D", Subject: "Chemistry", Chapter: "Mole Concept" }),
    q({ ID: "q4", Answer: "C", Subject: "Chemistry", Chapter: "Mole Concept" })
  ];
  const scored = scoreAttempt(questions, { q1: "B", q2: "C", q3: "" }, { negativeMarking: true });
  assert.equal(scored.maxMarks, 16);
  assert.equal(scored.correct, 1);
  assert.equal(scored.incorrect, 1);
  assert.equal(scored.unattempted, 2);
  assert.equal(scored.total, 3, "4 for the correct answer minus 1 negative");
  assert.equal(scored.percentage, 18.8);
  assert.equal(scored.accuracy, 50);
  assert.equal(scored.perSubject.Physics.marks, 3);
  assert.equal(scored.perSubject.Chemistry.marks, 0);
  assert.equal(scored.perChapter["Mole Concept"].total, 2);
});

test("negative marking can be disabled per test", () => {
  const questions = [q({ ID: "q1", Answer: "B" })];
  const scored = scoreAttempt(questions, { q1: "A" }, { negativeMarking: false });
  assert.equal(scored.total, 0);
  assert.equal(scored.negative, 0);
});

test("rank and percentile are never fabricated from thin data", () => {
  const scored = { total: 80 };
  const few = computeRanking(scored, [70, 90]);
  assert.equal(few.rank, null);
  assert.equal(few.percentile, null);
  assert.equal(few.reason, "NOT_ENOUGH_ATTEMPTS");

  const many = computeRanking(scored, [70, 90, 65, 80, 95, 40]);
  assert.equal(many.totalAttempts, 7);
  assert.equal(many.rank, 3, "95 and 90 are higher, 80 ties at rank 3");
  assert.equal(many.percentile, 57.1);
  assert.ok(MIN_ATTEMPTS_FOR_RANK >= 5);
});

test("questions are never serialised with their answer", () => {
  const question = q({ Explanation: "Because.", Solution: "Steps." });
  const safe = publicQuestion(question);
  assert.equal(safe.answer, undefined);
  assert.equal(safe.explanation, undefined);
  assert.equal(safe.solution, undefined);
  assert.ok(safe.options.length === 4);
  assert.ok(safe.text.length > 0);
});

test("bulk import accepts JSON and CSV", () => {
  const json = JSON.stringify([
    { Type: "single", Text: "Q1?", Options: ["A) one", "B) two", "C) three", "D) four"], Answer: "A", Subject: "Maths", Chapter: "Sets" },
    { Type: "numerical", Text: "2+2?", Answer: "4" }
  ]);
  const fromJson = parseBulkQuestions(json);
  assert.equal(fromJson.questions.length, 2);
  assert.equal(fromJson.questions[0].answer, "A");
  assert.equal(fromJson.questions[1].answer, 4);

  const csv = "Type,Text,Options,Answer\nsingle,\"Which?\",\"A) x|B) y\",B\n";
  const fromCsv = parseBulkQuestions(csv);
  assert.equal(fromCsv.questions.length, 1);
  assert.equal(fromCsv.questions[0].type, "single");

  assert.equal(parseBulkQuestions("").questions.length, 0);
});

test("test status reflects the publication and time window", () => {
  const now = new Date("2026-05-10T10:00:00Z");
  assert.equal(testStatus({ Status: "draft", StartAt: "", EndAt: "" }, now), "draft");
  assert.equal(testStatus({ Status: "published", StartAt: "2026-05-11T00:00:00Z", EndAt: "" }, now), "upcoming");
  assert.equal(testStatus({ Status: "published", StartAt: "2026-05-09T00:00:00Z", EndAt: "2026-05-11T00:00:00Z" }, now), "live");
  assert.equal(testStatus({ Status: "published", StartAt: "2026-05-01T00:00:00Z", EndAt: "2026-05-02T00:00:00Z" }, now), "closed");
  assert.equal(testStatus({ Status: "published", StartAt: "", EndAt: "", ResultAt: "2026-05-01T00:00:00Z" }, now), "result");
});

test("a question without text or options is rejected", () => {
  assert.equal(parseQuestion({ Type: "single", Options: OPTIONS }), null);
  assert.equal(parseQuestion({ Type: "single", Text: "Hi", Options: "" }), null);
  assert.ok(parseQuestion({ Type: "numerical", Text: "Hi", Answer: "1" }));
});

test('negative marks stored as "-1" are normalised to a magnitude — a wrong answer never adds marks', () => {
  const q = parseQuestion({ ID: "n1", Type: "single", Text: "Sign check", Options: ["A", "B"], Answer: "A", Marks: 4, NegativeMarks: "-1" });
  assert.equal(q.negative, 1);
  const scored = scoreAttempt([q], { n1: "B" }, { negativeMarking: true });
  assert.equal(scored.total, 0, "total is floored at zero");
  assert.equal(scored.details[0].awarded, -1);
  assert.equal(scored.negative, 1);
});
