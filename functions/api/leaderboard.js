import { withApi } from "../_lib/context.js";
import { cleanText } from "../_lib/validate.js";
import { publicStudent } from "../_lib/serialize.js";

/**
 * GET /api/leaderboard?scope=weekly|monthly|overall|batch&batchId=&exam=
 * Only public, safe profile fields are exposed (display name, XP, level, streak).
 */
export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"] }, async ({ repo, principal, query }) => {
    const scope = cleanText(query.get("scope"), { max: 20 }).toLowerCase() || "overall";
    const exam = cleanText(query.get("exam"), { max: 20 }).toUpperCase();
    const batchId = cleanText(query.get("batchId"), { max: 64 });

    let students = await repo.all("Students");
    students = students.filter(s => String(s.Status || "active").toLowerCase() === "active");
    if (exam && exam !== "ALL") students = students.filter(s => String(s.Exam || "").toUpperCase() === exam);

    if (scope === "batch") {
      if (!batchId) return { items: [], total: 0, scope, note: "Choose a batch to see its leaderboard." };
      const enrolled = new Set((await repo.findBy("Enrollments", "BatchId", batchId)).map(e => e.StudentUid));
      students = students.filter(s => enrolled.has(s.ID));
    }

    let rows = students.map(s => publicStudent(s));
    let note = null;

    if (scope === "weekly" || scope === "monthly") {
      const since = new Date(Date.now() - (scope === "weekly" ? 7 : 30) * 86400000).toISOString().slice(0, 10);
      const ledger = await repo.all("XpLedger");
      const earned = new Map();
      for (const entry of ledger) {
        if (entry.Date < since) continue;
        earned.set(entry.StudentUid, (earned.get(entry.StudentUid) || 0) + (Number(entry.XP) || 0));
      }
      rows = rows.map(r => ({ ...r, xp: earned.get(r.uid) || 0, periodXp: earned.get(r.uid) || 0 }))
        .filter(r => r.xp > 0)
        .sort((a, b) => b.xp - a.xp);
      note = rows.length ? null : `No XP was earned in the last ${scope === "weekly" ? "7" : "30"} days yet.`;
    } else {
      rows.sort((a, b) => b.xp - a.xp || b.streak - a.streak);
    }

    const limit = Math.min(100, Number(query.get("limit")) || 50);
    const me = rows.findIndex(r => r.uid === principal.uid);
    return {
      scope,
      items: rows.slice(0, limit).map((r, i) => ({ ...r, rank: i + 1 })),
      total: rows.length,
      me: me >= 0 ? { ...rows[me], rank: me + 1 } : null,
      note
    };
  });
