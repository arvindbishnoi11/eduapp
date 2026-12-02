import { withApi, audit } from "../../_lib/context.js";
import { canAccessLecture, loadXpRules } from "../../_lib/gamification.js";
import { badRequest, notFound } from "../../_lib/http.js";
import { cleanText, toNumber, newId } from "../../_lib/validate.js";
import { validateHeartbeat, ledgerMinutes, YOUTUBE_STATE } from "../../_lib/xp.js";
import { levelAt, levelsCrossed, mergeAchievements, evaluateAchievements, serializableAchievements } from "../../_lib/levels.js";
import { LIMITS } from "../../_lib/ratelimit.js";
import { studentCanSeeBatch, buildAccess } from "../../_lib/resources.js";

/**
 * POST /api/progress/heartbeat
 * Body: { lectureId, playerState, positionSec, durationSec }
 *
 * The browser reports *player state and position*; the server decides how many
 * seconds were genuinely watched and how much XP that is worth. A client can
 * never submit an XP value, and re-sending the same heartbeat earns nothing.
 */
export const onRequestPost = (request, env) =>
  withApi(request, env, { methods: ["POST"], limit: LIMITS.heartbeat }, async (ctx) => {
    const { repo, principal, body } = ctx;
    const lectureId = cleanText(body.lectureId, { max: 64 });
    if (!lectureId) throw badRequest("lectureId is required.", "VALIDATION");

    const lecture = await repo.find("Lectures", lectureId);
    if (!lecture || String(lecture.Status || "").toLowerCase() !== "published") throw notFound("Lecture not found.");

    const access = await buildAccess(repo, principal);
    if (lecture.BatchId) {
      const batch = await repo.find("Batches", lecture.BatchId);
      if (!studentCanSeeBatch(batch, access)) throw notFound("Lecture not found.");
    }

    const rules = await loadXpRules(repo);
    const rate = Number(lecture.XPRate) > 0 ? Number(lecture.XPRate) : rules.xpPerMinute;
    const now = Date.now();
    const durationSec = Math.max(0, toNumber(body.durationSec, "durationSec", { min: 0, max: 86400, integer: true, fallback: 0, required: false }));

    let session = await repo.findOneBy("WatchSessions", "StudentUid", principal.uid);
    const sessions = await repo.findBy("WatchSessions", "StudentUid", principal.uid);
    session = sessions.find(s => s.LectureId === lectureId) || null;

    const validation = validateHeartbeat({
      playerState: toNumber(body.playerState, "playerState", { min: -1, max: 5, integer: true, fallback: YOUTUBE_STATE.PAUSED, required: false }),
      positionSec: toNumber(body.positionSec, "positionSec", { min: 0, max: 86400, fallback: 0, required: false }),
      durationSec: durationSec || Number(session?.DurationSec) || 0,
      session: session ? {
        lastPositionSec: Number(session.LastPositionSec) || 0,
        lastHeartbeatAt: Number(session.LastHeartbeatAt) || 0,
        watchedSeconds: Number(session.WatchedSeconds) || 0,
        completed: String(session.Completed).toLowerCase() === "true"
      } : null,
      now,
      rules
    });

    const prevWatched = Number(session?.WatchedSeconds) || 0;
    const credit = validation.creditSeconds || 0;
    const watchedSeconds = validation.watchedSeconds ?? prevWatched;
    const wasCompleted = String(session?.Completed).toLowerCase() === "true";
    const nowCompleted = validation.completed || (durationSec > 0 && watchedSeconds >= durationSec * rules.completionRatio);

    const prevXp = rate > 0 ? Math.floor(prevWatched / 60 * rate) : 0;
    const nextXp = rate > 0 ? Math.floor(watchedSeconds / 60 * rate) : 0;
    let xpGain = Math.max(0, nextXp - prevXp);

    // Daily cap — enforced from the ledger, which is server-written only.
    const today = new Date(now).toISOString().slice(0, 10);
    const ledgerToday = (await repo.findBy("XpLedger", "StudentUid", principal.uid)).filter(r => r.Date === today);
    const dailyXp = ledgerToday.reduce((sum, r) => sum + (Number(r.XP) || 0), 0);
    const capped = dailyXp >= rules.dailyXpLimit;
    if (capped) xpGain = 0;
    else if (dailyXp + xpGain > rules.dailyXpLimit) xpGain = Math.max(0, rules.dailyXpLimit - dailyXp);

    const sessionRow = await repo.put("WatchSessions", {
      ID: session?.ID || newId("ws"),
      StudentUid: principal.uid,
      LectureId: lectureId,
      SeriesId: lecture.SeriesId || "",
      BatchId: lecture.BatchId || "",
      LastPositionSec: String(validation.newPositionSec ?? (Number(session?.LastPositionSec) || 0)),
      DurationSec: String(durationSec || Number(session?.DurationSec) || 0),
      WatchedSeconds: String(watchedSeconds),
      RealSeconds: String((Number(session?.RealSeconds) || 0) + (session?.LastHeartbeatAt ? Math.round((now - Number(session.LastHeartbeatAt)) / 1000) : 0)),
      Completed: nowCompleted ? "true" : "false",
      LastHeartbeatAt: String(now),
      LastIntervalEnd: String(watchedSeconds),
      DailyXp: String(dailyXp + xpGain),
      Date: today
    });

    const minutesCovered = xpGain > 0 ? ledgerMinutes({ previousWatched: prevWatched, creditSeconds: credit, lectureId }) : [];
    if (xpGain > 0 && minutesCovered.length) {
      await repo.put("XpLedger", {
        ID: newId("xp"),
        StudentUid: principal.uid,
        LectureId: lectureId,
        SessionId: sessionRow.ID,
        Minutes: JSON.stringify(minutesCovered),
        Seconds: String(credit),
        XP: String(xpGain),
        Date: today,
        At: new Date(now).toISOString()
      });
    }

    // ---- student aggregates -------------------------------------------------
    const student = await repo.findOneBy("Students", "ID", principal.uid);
    const before = student || {};
    const totalXp = (Number(before.TotalXP) || 0) + xpGain;
    const levelsRaw = await repo.getSetting("achievements", null);
    const levelsSetting = await repo.getSettingJson("levels", null);
    const ladder = Array.isArray(levelsSetting) && levelsSetting.length
      ? levelsSetting.map((l, i) => ({ level: i + 1, name: String(l.name || `Level ${i + 1}`), xp: Number(l.xp) || 0 }))
      : null;
    const levelBefore = levelAt(ladder || undefined, Number(before.TotalXP) || 0);
    const levelAfter = levelAt(ladder || undefined, totalXp);

    const lastActive = String(before.LastActiveDate || "");
    let streak = Number(before.Streak) || 0;
    let streakChanged = false;
    if (lastActive !== today && (credit > 0 || xpGain > 0)) {
      const yesterday = new Date(now - 86400000).toISOString().slice(0, 10);
      streak = lastActive === yesterday ? streak + 1 : 1;
      streakChanged = true;
    }

    const completedDelta = !wasCompleted && nowCompleted ? 1 : 0;
    const updatedStudent = await repo.put("Students", {
      ...before,
      ID: principal.uid,
      TotalXP: String(totalXp),
      Level: String(levelAfter.level),
      Streak: String(streak),
      StudyMinutes: String((Number(before.StudyMinutes) || 0) + (completedDelta ? Math.round(watchedSeconds / 60) : 0)),
      CompletedLectures: String((Number(before.CompletedLectures) || 0) + completedDelta),
      LastActiveDate: lastActive === today ? lastActive : today
    });

    const stats = {
      totalXp, streak, studyMinutes: Number(updatedStudent.StudyMinutes) || 0,
      completedLectures: Number(updatedStudent.CompletedLectures) || 0,
      testsAttempted: Number(updatedStudent.TestsAttempted) || 0,
      perfectScores: Number(before.BestScore) >= 100 ? 1 : 0
    };
    const earned = safeArray(before.Achievements);
    const rulesList = mergeAchievements(levelsRaw);
    const { earned: allEarned, newly } = evaluateAchievements(rulesList, stats, earned);
    if (newly.length) {
      await repo.put("Students", { ...updatedStudent, Achievements: JSON.stringify(allEarned) });
    }

    if (xpGain > 0) {
      await audit(repo, { uid: principal.uid, email: principal.email }, "xp.award", {
        targetType: "lecture", targetId: lectureId, detail: { xp: xpGain, seconds: credit }, ip: ctx.ip
      });
    } else if (!validation.ok) {
      await audit(repo, { uid: principal.uid, email: principal.email }, "xp.rejected", {
        targetType: "lecture", targetId: lectureId, detail: { reason: validation.reason }, ip: ctx.ip
      });
    }

    return {
      creditSeconds: credit,
      reason: validation.reason || null,
      xpGained: xpGain,
      totalXp,
      dailyXp: dailyXp + xpGain,
      dailyXpLimit: rules.dailyXpLimit,
      xpPerMinute: rate,
      pendingSeconds: watchedSeconds % 60,
      level: levelAfter,
      levelUp: levelAfter.level > levelBefore.level,
      levelsCrossed: levelsCrossed(ladder || [], Number(before.TotalXP) || 0, totalXp).map(l => ({ level: l.level, name: l.name })),
      newAchievements: newly.map(id => (rulesList.find(r => r.id === id) || { id, name: id })),
      progress: {
        positionSec: validation.newPositionSec ?? 0,
        watchedSeconds,
        durationSec: durationSec || Number(sessionRow.DurationSec) || 0,
        completed: nowCompleted
      },
      streak,
      streakChanged
    };
  });

function safeArray(raw) {
  if (Array.isArray(raw)) return raw;
  try { const v = JSON.parse(raw || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}

export { canAccessLecture, serializableAchievements };
