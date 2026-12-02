import test from "node:test";
import assert from "node:assert/strict";
import {
  validateHeartbeat, xpForSeconds, ledgerMinutes, updateStreak, remainingDailySeconds,
  DEFAULT_XP_RULES, parseXpRules, YOUTUBE_STATE, suspiciousSignals
} from "../functions/_lib/xp.js";

const PLAYING = YOUTUBE_STATE.PLAYING;
const rules = DEFAULT_XP_RULES;
const T0 = 1_700_000_000_000;

function hb(overrides = {}) {
  return validateHeartbeat({
    playerState: PLAYING, positionSec: 100, durationSec: 600, session: null, now: T0, rules,
    ...overrides
  });
}

test("5 XP per eligible minute", () => {
  assert.equal(xpForSeconds(60, rules), 5);
  assert.equal(xpForSeconds(600, rules), 50);
  assert.equal(xpForSeconds(3600, rules), 300);
  assert.equal(xpForSeconds(30, rules), 2);
  assert.equal(xpForSeconds(0, rules), 0);
  assert.equal(xpForSeconds(60, parseXpRules({ xpPerMinute: 10 })), 10);
});

test("the first heartbeat of a session earns nothing", () => {
  const r = hb();
  assert.equal(r.ok, true);
  assert.equal(r.creditSeconds, 0);
  assert.equal(r.reason, "SESSION_START");
  assert.equal(r.newPositionSec, 100);
});

test("steady playback is credited", () => {
  const session = { lastPositionSec: 100, lastHeartbeatAt: T0, watchedSeconds: 0 };
  const r = validateHeartbeat({ playerState: PLAYING, positionSec: 110, durationSec: 600, session, now: T0 + 10_000, rules });
  assert.equal(r.creditSeconds, 10);
  assert.equal(r.watchedSeconds, 10);
});

test("pausing awards no XP", () => {
  const session = { lastPositionSec: 100, lastHeartbeatAt: T0, watchedSeconds: 30 };
  for (const state of [YOUTUBE_STATE.PAUSED, YOUTUBE_STATE.BUFFERING, YOUTUBE_STATE.UNSTARTED, YOUTUBE_STATE.CUED]) {
    const r = validateHeartbeat({ playerState: state, positionSec: 140, durationSec: 600, session, now: T0 + 40_000, rules });
    assert.equal(r.creditSeconds, 0, `state ${state}`);
    assert.equal(r.reason, "NOT_PLAYING");
    assert.equal(r.newPositionSec, 140, "position is still recorded so resume works");
  }
});

test("seeking never earns XP", () => {
  const session = { lastPositionSec: 100, lastHeartbeatAt: T0, watchedSeconds: 0 };
  const forward = validateHeartbeat({ playerState: PLAYING, positionSec: 400, durationSec: 600, session, now: T0 + 10_000, rules });
  assert.equal(forward.creditSeconds, 0);
  assert.equal(forward.reason, "SEEK_FORWARD");

  const backward = validateHeartbeat({ playerState: PLAYING, positionSec: 20, durationSec: 600, session, now: T0 + 10_000, rules });
  assert.equal(backward.creditSeconds, 0);
  assert.equal(backward.reason, "SEEK_BACKWARD");
});

test("claimed media time can never exceed real elapsed time", () => {
  const session = { lastPositionSec: 100, lastHeartbeatAt: T0, watchedSeconds: 0 };
  // Claims 60 seconds of video but only 5 real seconds passed.
  const r = validateHeartbeat({ playerState: PLAYING, positionSec: 160, durationSec: 600, session, now: T0 + 5_000, rules });
  assert.equal(r.creditSeconds, 5);
});

test("replayed heartbeats are rejected", () => {
  const session = { lastPositionSec: 100, lastHeartbeatAt: T0, watchedSeconds: 0 };
  const r = validateHeartbeat({ playerState: PLAYING, positionSec: 110, durationSec: 600, session, now: T0 + 500, rules });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "HEARTBEAT_TOO_SOON");
});

test("long silences are not credited", () => {
  const session = { lastPositionSec: 100, lastHeartbeatAt: T0, watchedSeconds: 0 };
  const r = validateHeartbeat({ playerState: PLAYING, positionSec: 400, durationSec: 600, session, now: T0 + 600_000, rules });
  assert.equal(r.creditSeconds, 0);
});

test("invalid positions are rejected", () => {
  const r = validateHeartbeat({ playerState: PLAYING, positionSec: NaN, durationSec: 600, session: null, now: T0, rules });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "INVALID_POSITION");
  assert.equal(validateHeartbeat({ playerState: PLAYING, positionSec: -5, durationSec: 600, session: null, now: T0, rules }).ok, false);
});

test("completion requires 90% of the duration, not merely opening the player", () => {
  const short = validateHeartbeat({
    playerState: PLAYING, positionSec: 60, durationSec: 600,
    session: { lastPositionSec: 0, lastHeartbeatAt: T0, watchedSeconds: 0 }, now: T0 + 60_000, rules
  });
  assert.equal(short.completed, false);
  const almost = validateHeartbeat({
    playerState: PLAYING, positionSec: 550, durationSec: 600,
    session: { lastPositionSec: 540, lastHeartbeatAt: T0, watchedSeconds: 540 }, now: T0 + 10_000, rules
  });
  assert.equal(almost.completed, true);
});

test("the ledger covers each watched minute exactly once", () => {
  assert.deepEqual(ledgerMinutes({ previousWatched: 0, creditSeconds: 75, lectureId: "L1" }), ["L1:0"]);
  assert.deepEqual(ledgerMinutes({ previousWatched: 130, creditSeconds: 50, lectureId: "L1" }), ["L1:2"]);
  assert.deepEqual(ledgerMinutes({ previousWatched: 10, creditSeconds: 20, lectureId: "L1" }), [], "no full minute completed");
  assert.deepEqual(ledgerMinutes({ previousWatched: 0, creditSeconds: 180, lectureId: "L1" }), ["L1:0", "L1:1", "L1:2"]);
});

test("daily cap maths", () => {
  assert.equal(remainingDailySeconds({ awardedTodayXp: 0, rules }).capped, false);
  assert.equal(remainingDailySeconds({ awardedTodayXp: 4000, rules }).capped, true);
  assert.equal(remainingDailySeconds({ awardedTodayXp: 3990, rules }).remainingXp, 10);
  assert.equal(remainingDailySeconds({ awardedTodayXp: 0, rules: parseXpRules({ xpPerMinute: 0 }) }).remainingSeconds, Infinity);
});

test("streaks increment on consecutive days and reset after a gap", () => {
  const today = new Date("2026-03-10T10:00:00Z");
  assert.deepEqual(updateStreak("", today), { streak: 1, lastActiveDate: "2026-03-10", continued: false });
  assert.equal(updateStreak("2026-03-09", today).continued, true);
  assert.equal(updateStreak("2026-03-09", today).increment, true);
  assert.equal(updateStreak("2026-03-07", today).reset, true);
  assert.equal(updateStreak("2026-03-10", today).streak, null, "same day keeps the existing streak");
});

test("suspicious sessions are flagged", () => {
  const signals = suspiciousSignals([
    { lectureId: "a", dailyXp: 99999, watchedSeconds: 100, realSeconds: 100 },
    { lectureId: "b", dailyXp: 10, watchedSeconds: 5000, realSeconds: 100 }
  ], rules);
  const types = signals.map(s => s.type);
  assert.ok(types.includes("DAILY_CAP_EXCEEDED"));
  assert.ok(types.includes("WATCH_RATE_ANOMALY"));
});
