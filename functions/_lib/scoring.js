/**
 * Test scoring engine. Pure logic — the only place marks are calculated.
 * The client never sends a score; it sends answers and the server grades them.
 */

export const QUESTION_TYPES = [
  { id: "single", label: "Single correct MCQ" },
  { id: "multiple", label: "Multiple correct MCQ" },
  { id: "numerical", label: "Numerical answer" },
  { id: "integer", label: "Integer answer" },
  { id: "truefalse", label: "True / False" },
  { id: "assertion", label: "Assertion and Reason" },
  { id: "match", label: "Match the following" }
];

export const DIFFICULTIES = ["Easy", "Medium", "Hard"];

/** Default marking scheme used when a question does not override it. */
export const DEFAULT_MARKS = { positive: 4, negative: 1 };

export function parseQuestion(raw, index = 0) {
  if (!raw || typeof raw !== "object") return null;
  const type = QUESTION_TYPES.some(t => t.id === raw.Type) ? raw.Type : "single";
  const options = normaliseOptions(raw.Options);
  const answer = normaliseAnswer(type, raw.Answer ?? raw.CorrectAnswer, options);
  const explanation = String(raw.Explanation ?? "").trim();
  const text = String(raw.Text ?? raw.Question ?? "").trim();
  if (!text) return null;
  if (!options.length && !["numerical", "integer"].includes(type)) return null;
  return {
    id: String(raw.ID || `q_${index}`),
    number: Number(raw.Number) || index + 1,
    type,
    text,
    image: String(raw.Image || "").trim(),
    options,
    answer,
    marks: Math.abs(toNum(raw.Marks, DEFAULT_MARKS.positive)),
    // Stored as a magnitude in the sheet ("1"); "-1" is also accepted and normalised,
    // so a wrong answer can never *add* marks.
    negative: Math.abs(toNum(raw.NegativeMarks, DEFAULT_MARKS.negative)),
    explanation,
    difficulty: DIFFICULTIES.includes(raw.Difficulty) ? raw.Difficulty : "Medium",
    subject: String(raw.Subject || "").trim(),
    chapter: String(raw.Chapter || "").trim(),
    solution: String(raw.Solution || "").trim()
  };
}

function toNum(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function normaliseOptions(raw) {
  let list = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw); } catch { list = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean); }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item, i) => {
      if (typeof item === "string") {
        const m = /^([A-Ha-h1-8])[).:-]\s*(.+)$/s.exec(item.trim());
        return { key: m ? m[1].toUpperCase() : String.fromCharCode(65 + i), text: (m ? m[2] : item).trim() };
      }
      if (item && typeof item === "object") {
        return { key: String(item.key || item.label || String.fromCharCode(65 + i)).toUpperCase(), text: String(item.text || item.value || "").trim() };
      }
      return null;
    })
    .filter(o => o && (o.text || true))
    .slice(0, 8)
    .map((o, i) => ({ key: o.key || String.fromCharCode(65 + i), text: o.text }));
}

/** Options are hidden until the result is released; the answer is never serialised. */
export function publicQuestion(q) {
  return {
    id: q.id, number: q.number, type: q.type, text: q.text, image: q.image,
    options: q.options, marks: q.marks, negative: q.negative, subject: q.subject, chapter: q.chapter
  };
}

function normaliseAnswer(type, raw, options) {
  if (raw === undefined || raw === null || raw === "") return null;
  if (type === "numerical" || type === "integer") {
    const n = Number(String(raw).replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  if (type === "truefalse") {
    const s = String(raw).trim().toLowerCase();
    if (["true", "t", "yes", "1", "correct"].includes(s)) return true;
    if (["false", "f", "no", "0", "incorrect"].includes(s)) return false;
    return null;
  }
  if (type === "multiple" || type === "assertion") {
    let list = raw;
    if (typeof raw === "string") {
      const sep = raw.includes(",") || raw.includes("|") ? /[,|]/ : "";
      list = sep ? raw.split(sep) : raw.split("");
    }
    return [...new Set((Array.isArray(list) ? list : []).map(k => keyOf(k, options)))].filter(Boolean).sort();
  }
  if (type === "match") {
    if (typeof raw === "string") {
      try { return JSON.parse(raw); } catch { return raw.split(/[;,]/).map(s => s.trim()).filter(Boolean); }
    }
    return raw;
  }
  return keyOf(raw, options);
}

/** Map "A", "1", "Option A" or an option text to its canonical key. */
export function keyOf(value, options) {
  if (value === undefined || value === null) return "";
  const raw = String(value).trim();
  if (!raw) return "";
  const upper = raw.toUpperCase();
  const byKey = (options || []).find(o => o.key.toUpperCase() === upper);
  if (byKey) return byKey.key;
  const byText = (options || []).find(o => o.text.trim().toLowerCase() === raw.toLowerCase());
  if (byText) return byText.key;
  const m = /^([A-H])\b/.exec(upper);
  if (m && (options || []).some(o => o.key === m[1])) return m[1];
  return upper.slice(0, 1);
}

function isCorrect(q, answer) {
  if (answer === null || answer === undefined || answer === "") return false;
  const correct = q.answer;
  if (correct === null || correct === undefined) return false;
  switch (q.type) {
    case "numerical":
    case "integer": {
      const a = Number(answer), c = Number(correct);
      if (!Number.isFinite(a) || !Number.isFinite(c)) return false;
      if (q.type === "integer") return Math.round(a) === Math.round(c);
      return Math.abs(a - c) <= Math.max(0.01, Math.abs(c) * 0.005);
    }
    case "truefalse": {
      const a = answer === true || String(answer).toLowerCase() === "true" || answer === "1";
      return a === Boolean(correct);
    }
    case "multiple":
    case "assertion": {
      return normaliseKeys(q, answer) !== "" && normaliseKeys(q, answer) === normaliseKeys(q, correct);
    }
    case "match":
      return canonicalMatch(answer) !== "" && canonicalMatch(answer) === canonicalMatch(correct);
    default:
      return keyOf(answer, q.options) === keyOf(correct, q.options) && keyOf(correct, q.options) !== "";
  }
}

/** "A,C" | ["A","C"] | ["a"] → "A,C" (sorted, canonical option keys). */
function normaliseKeys(q, value) {
  const list = typeof value === "string"
    ? (value.includes(",") || value.includes("|") ? value.split(/[,|]/) : value.split(""))
    : (Array.isArray(value) ? value : [value]);
  return [...new Set(list.map(k => keyOf(k, q.options)).filter(Boolean))].sort().join(",");
}

/** Canonical form for match-the-following answers, independent of input shape. */
function canonicalMatch(value) {
  if (value === null || value === undefined) return "";
  let list = value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    try { const parsed = JSON.parse(trimmed); list = Array.isArray(parsed) ? parsed : trimmed.split(/[;,]/); }
    catch { list = trimmed.split(/[;,]/); }
  }
  const items = (Array.isArray(list) ? list : [list]).map(v => String(v).trim()).filter(Boolean);
  return items.map(s => s.toUpperCase()).join("|");
}

/** Grade a single question. Partial credit for multiple-correct (JEE style). */
export function gradeQuestion(q, answer) {
  const attempted = answer !== undefined && answer !== null && answer !== "" &&
    !(Array.isArray(answer) && answer.length === 0);
  if (!attempted) return { attempted: false, correct: false, partial: false, marks: 0, negative: 0 };
  if (q.type === "multiple") {
    const given = normaliseKeys(q, answer) ? normaliseKeys(q, answer).split(",") : [];
    const correctKeys = (Array.isArray(q.answer) ? q.answer : [q.answer]).map(k => keyOf(k, q.options)).filter(Boolean);
    if (!given.length) return { attempted: false, correct: false, partial: false, marks: 0, negative: 0 };
    const wrong = given.some(k => !correctKeys.includes(k));
    const allRight = !wrong && correctKeys.every(k => given.includes(k));
    if (allRight) return { attempted: true, correct: true, partial: false, marks: q.marks, negative: 0 };
    if (wrong) return { attempted: true, correct: false, partial: false, marks: 0, negative: q.negative };
    // subset of correct answers → partial credit, no negative marking
    return { attempted: true, correct: false, partial: true, marks: +(q.marks * (given.length / correctKeys.length)).toFixed(2), negative: 0 };
  }
  const correct = isCorrect(q, answer);
  return {
    attempted: true,
    correct,
    partial: false,
    marks: correct ? q.marks : 0,
    negative: correct ? 0 : q.negative
  };
}

/**
 * Grade a whole attempt.
 * @param {Array} questions parsed questions
 * @param {Object<string, any>} answers map of questionId → answer
 * @param {object} settings {negativeMarking: boolean}
 */
export function scoreAttempt(questions, answers, settings = {}) {
  const useNegative = settings.negativeMarking !== false;
  let total = 0, positive = 0, negativeTotal = 0, maxMarks = 0;
  let attempted = 0, correctCount = 0, incorrectCount = 0, unattempted = 0, partialCount = 0;
  const perSubject = {}, perChapter = {}, details = [];

  for (const q of questions) {
    const raw = answers?.[q.id];
    const g = gradeQuestion(q, raw);
    const neg = useNegative ? g.negative : 0;
    const awarded = g.marks - neg;
    maxMarks += q.marks;
    if (g.attempted) {
      attempted++;
      if (g.correct) correctCount++;
      else if (g.partial) partialCount++;
      else incorrectCount++;
    } else unattempted++;
    positive += g.marks;
    negativeTotal += neg;
    total += awarded;
    details.push({ questionId: q.id, number: q.number, type: q.type, subject: q.subject, chapter: q.chapter, ...g, awarded });

    const subject = q.subject || "General";
    perSubject[subject] = perSubject[subject] || { attempted: 0, correct: 0, marks: 0, max: 0, total: 0 };
    perSubject[subject].total++;
    perSubject[subject].max += q.marks;
    if (g.attempted) { perSubject[subject].attempted++; perSubject[subject].marks += awarded; }
    if (g.correct) perSubject[subject].correct++;

    const chapter = q.chapter || "General";
    perChapter[chapter] = perChapter[chapter] || { attempted: 0, correct: 0, marks: 0, max: 0, total: 0 };
    perChapter[chapter].total++;
    perChapter[chapter].max += q.marks;
    if (g.attempted) { perChapter[chapter].attempted++; perChapter[chapter].marks += awarded; }
    if (g.correct) perChapter[chapter].correct++;
  }

  const finalTotal = Math.max(0, Math.round((total + Number.EPSILON) * 100) / 100);
  return {
    total: finalTotal,
    maxMarks: Math.round(maxMarks * 100) / 100,
    positive: Math.round(positive * 100) / 100,
    negative: Math.round(negativeTotal * 100) / 100,
    attempted, correct: correctCount, incorrect: incorrectCount, unattempted, partial: partialCount,
    accuracy: attempted ? Math.round(correctCount / attempted * 1000) / 10 : 0,
    percentage: maxMarks ? Math.round(finalTotal / maxMarks * 1000) / 10 : 0,
    perSubject, perChapter, details
  };
}

/**
 * Percentile and rank are only published when enough comparable attempts exist.
 * Never fabricate them from thin data.
 */
export const MIN_ATTEMPTS_FOR_RANK = 5;

export function computeRanking(scored, otherScores) {
  const scores = (otherScores || []).map(Number).filter(Number.isFinite);
  const all = [...scores, scored.total];
  if (all.length < MIN_ATTEMPTS_FOR_RANK) return { rank: null, percentile: null, totalAttempts: all.length, reason: "NOT_ENOUGH_ATTEMPTS" };
  const sorted = [...all].sort((a, b) => b - a);
  const better = sorted.filter(s => s > scored.total).length;
  const rank = better + 1;
  const percentile = Math.round(((all.length - rank) / all.length) * 1000) / 10;
  return { rank, percentile, totalAttempts: all.length, reason: null };
}

/** Test availability window. Returns a status string for the student UI. */
export function testStatus(test, now = new Date()) {
  const start = test.StartAt ? new Date(test.StartAt) : null;
  const end = test.EndAt ? new Date(test.EndAt) : null;
  const resultAt = test.ResultAt ? new Date(test.ResultAt) : null;
  if (String(test.Status || "").toLowerCase() !== "published") return "draft";
  if (resultAt && now >= resultAt) return "result";
  if (start && now < start) return "upcoming";
  if (end && now > end) return "closed";
  return "live";
}

/** Parse a CSV/JSON question bulk-import payload. */
export function parseBulkQuestions(input) {
  const text = String(input || "").trim();
  if (!text) return { questions: [], errors: ["Empty import."] };
  let rows = [];
  try {
    const parsed = JSON.parse(text);
    rows = Array.isArray(parsed) ? parsed : parsed.questions || [];
  } catch {
    rows = parseCsv(text);
  }
  const questions = [], errors = [];
  rows.forEach((row, i) => {
    const q = parseQuestion(row, i);
    if (q && q.text) questions.push(q);
    else errors.push(`Row ${i + 1}: missing question text or options.`);
  });
  return { questions, errors };
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const split = line => {
    const out = []; let cur = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted; }
      else if (ch === "," && !quoted) { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(s => s.trim());
  };
  const headers = split(lines[0]);
  return lines.slice(1).map(line => {
    const cells = split(line);
    const obj = {};
    headers.forEach((h, i) => { obj[h] = cells[i] ?? ""; });
    return obj;
  });
}
