/**
 * XP engine — validation and award maths for eligible lecture watching.
 * Pure logic: everything here is unit-tested and runs identically on the server.
 *
 * Default rule: 5 XP per eligible minute. XP is only granted for playback the
 * server can corroborate from the YouTube player's reported state + position.
 */

export const DEFAULT_XP_RULES = {
  xpPerMinute: 5,
  /** Hard daily ceiling per student, defends against a stuck/looping client. */
  dailyXpLimit: 4000,
  /** A heartbeat may claim at most this many seconds of watching. */
  maxChunkSeconds: 90,
  /** Ignore claims shorter than this (rounding noise, seek ticks). */
  minChunkSeconds: 4,
  /** A heartbeat arriving later than this after the previous one is treated as
   *  a new session — the gap is not credited (tab may have been backgrounded). */
  maxHeartbeatGapSeconds: 240,
  /** A lecture counts as completed at this fraction of its duration. */
  completionRatio: 0.9,
  /** Minimum real seconds between two credited heartbeats. */
  minHeartbeatSpacingSeconds: 3
};

export function parseXpRules(raw) {
  if (!raw) return { ...DEFAULT_XP_RULES };
  let parsed = raw;
  if (typeof raw === "string") { try { parsed = JSON.parse(raw); } catch { return { ...DEFAULT_XP_RULES }; } }
  const num = (key, min, max) => {
    const v = Number(parsed?.[key]);
    if (!Number.isFinite(v)) return DEFAULT_XP_RULES[key];
    return Math.min(max, Math.max(min, v));
  };
  return {
    xpPerMinute: num("xpPerMinute", 0, 100),
    dailyXpLimit: num("dailyXpLimit", 50, 100000),
    maxChunkSeconds: num("maxChunkSeconds", 10, 600),
    minChunkSeconds: num("minChunkSeconds", 1, 60),
    maxHeartbeatGapSeconds: num("maxHeartbeatGapSeconds", 30, 3600),
    completionRatio: Math.min(1, Math.max(0.5, Number(parsed?.completionRatio) || DEFAULT_XP_RULES.completionRatio)),
    minHeartbeatSpacingSeconds: num("minHeartbeatSpacingSeconds", 1, 60)
  };
}

export const YOUTUBE_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

/**
 * Validate one heartbeat against the stored session state.
 *
 * @param {object} p
 * @param {number} p.playerState   YouTube player state reported by the client.
 * @param {number} p.positionSec   Current playback position.
 * @param {number} p.durationSec   Video duration (0 when unknown).
 * @param {object} p.session       Stored session: lastPositionSec, lastHeartbeatAt,
 *                                 watchedSeconds, completed, lastIntervalEnd.
 * @param {number} p.now           Server epoch ms.
 * @param {object} p.rules         Parsed XP rules.
 * @returns {{ok:boolean, creditSeconds:number, reason?:string, completed:boolean, watchedSeconds:number, newPositionSec:number}}
 */
export function validateHeartbeat({ playerState, positionSec, durationSec, session, now, rules }) {
  const r = rules || DEFAULT_XP_RULES;
  const prev = session || {};
  const lastPosition = Number(prev.lastPositionSec) || 0;
  const lastAt = Number(prev.lastHeartbeatAt) || 0;
  const watched = Number(prev.watchedSeconds) || 0;
  const duration = Math.max(0, Number(durationSec) || Number(prev.durationSec) || 0);

  const position = Number(positionSec);
  if (!Number.isFinite(position) || position < 0) {
    return reject("INVALID_POSITION", { watchedSeconds: watched, newPositionSec: lastPosition, completed: Boolean(prev.completed) });
  }

  const state = Number(playerState);
  if (state !== YOUTUBE_STATE.PLAYING) {
    // Paused/buffering/ended: record position so resume works, award nothing.
    return { ok: true, creditSeconds: 0, reason: "NOT_PLAYING", watchedSeconds: watched, newPositionSec: position, completed: Boolean(prev.completed) || state === YOUTUBE_STATE.ENDED && duration > 0 && position >= duration * r.completionRatio };
  }

  if (lastAt && now - lastAt < r.minHeartbeatSpacingSeconds * 1000) {
    return reject("HEARTBEAT_TOO_SOON", { watchedSeconds: watched, newPositionSec: lastPosition, completed: Boolean(prev.completed) });
  }

  // First heartbeat of a session establishes position only — no credit.
  if (!lastAt) {
    return { ok: true, creditSeconds: 0, reason: "SESSION_START", watchedSeconds: watched, newPositionSec: position, completed: Boolean(prev.completed) };
  }

  const elapsedReal = (now - lastAt) / 1000;
  const advanced = position - lastPosition;

  // Seeking backwards or a big forward jump is never credited.
  if (advanced < -3) {
    return { ok: true, creditSeconds: 0, reason: "SEEK_BACKWARD", watchedSeconds: watched, newPositionSec: position, completed: Boolean(prev.completed) };
  }
  if (advanced > r.maxChunkSeconds + 5) {
    return { ok: true, creditSeconds: 0, reason: "SEEK_FORWARD", watchedSeconds: watched, newPositionSec: position, completed: Boolean(prev.completed) };
  }

  // The claimed media time can never exceed the real time that passed.
  let credit = Math.min(advanced, elapsedReal);
  // Long silences (background tab, sleep) are not credited.
  if (elapsedReal > r.maxHeartbeatGapSeconds) credit = 0;
  credit = Math.max(0, Math.floor(credit));

  if (credit > 0 && credit < r.minChunkSeconds) {
    return { ok: true, creditSeconds: 0, reason: "BELOW_MINIMUM", watchedSeconds: watched, newPositionSec: position, completed: Boolean(prev.completed) };
  }

  const watchedSeconds = watched + credit;
  const completed = Boolean(prev.completed) || (duration > 0 && watchedSeconds >= duration * r.completionRatio);
  return { ok: true, creditSeconds: credit, watchedSeconds, newPositionSec: position, completed, durationSec: duration };
}

function reject(reason, extra) {
  return { ok: false, creditSeconds: 0, reason, ...extra };
}

export function xpForSeconds(creditSeconds, rules) {
  const r = rules || DEFAULT_XP_RULES;
  return Math.floor((Number(creditSeconds) || 0) / 60 * r.xpPerMinute);
}

/** Split a heartbeat into per-minute ledger entries so each minute is unique. */
export function ledgerMinutes({ previousWatched, creditSeconds, lectureId }) {
  const start = Math.floor((Number(previousWatched) || 0) / 60);
  const end = Math.floor(((Number(previousWatched) || 0) + (Number(creditSeconds) || 0)) / 60);
  const minutes = [];
  for (let m = start; m < end; m++) minutes.push(`${lectureId}:${m}`);
  return minutes;
}

/** Server-side daily cap check. Returns remaining allowance in seconds. */
export function remainingDailySeconds({ awardedTodayXp, rules, xpPerMinute }) {
  const r = rules || DEFAULT_XP_RULES;
  const rate = xpPerMinute === undefined ? r.xpPerMinute : xpPerMinute;
  if (!rate) return { remainingXp: r.dailyXpLimit, remainingSeconds: Infinity, capped: false };
  const remainingXp = Math.max(0, r.dailyXpLimit - (Number(awardedTodayXp) || 0));
  return { remainingXp, remainingSeconds: Math.floor(remainingXp / rate * 60), capped: remainingXp <= 0 };
}

/**
 * Streak maintenance. `lastActiveDate` is an ISO date (YYYY-MM-DD, UTC).
 * Consecutive days increment; a missed day resets to 1.
 */
export function updateStreak(lastActiveDate, today = new Date()) {
  const iso = d => d.toISOString().slice(0, 10);
  const todayIso = iso(today);
  if (!lastActiveDate) return { streak: 1, lastActiveDate: todayIso, continued: false };
  if (lastActiveDate === todayIso) return { streak: null, lastActiveDate: todayIso, continued: false };
  const yesterday = new Date(today.getTime() - 86400000);
  if (lastActiveDate === iso(yesterday)) return { streak: 1, lastActiveDate: todayIso, continued: true, increment: true };
  return { streak: 1, lastActiveDate: todayIso, continued: false, reset: true };
}

/** Suspicious-activity signals used by the admin analytics view. */
export function suspiciousSignals(sessions, rules) {
  const r = rules || DEFAULT_XP_RULES;
  const signals = [];
  for (const s of sessions || []) {
    if (Number(s.dailyXp) > r.dailyXpLimit) signals.push({ lectureId: s.lectureId, type: "DAILY_CAP_EXCEEDED" });
    if (Number(s.watchedSeconds) > 0 && Number(s.realSeconds) > 0 && Number(s.watchedSeconds) / Number(s.realSeconds) > 1.2) {
      signals.push({ lectureId: s.lectureId, type: "WATCH_RATE_ANOMALY" });
    }
  }
  return signals;
}
