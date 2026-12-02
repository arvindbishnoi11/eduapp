import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LEVELS, levelAt, levelsCrossed, evaluateAchievements, mergeAchievements,
  serializableAchievements, parseLevels, DEFAULT_ACHIEVEMENTS
} from "../functions/_lib/levels.js";

test("the default ladder matches the specification", () => {
  assert.deepEqual(DEFAULT_LEVELS.map(l => l.xp), [0, 100, 250, 450, 700]);
});

test("level lookup and progress to the next level", () => {
  assert.equal(levelAt(DEFAULT_LEVELS, 0).level, 1);
  assert.equal(levelAt(DEFAULT_LEVELS, 99).level, 1);
  assert.equal(levelAt(DEFAULT_LEVELS, 100).level, 2);
  assert.equal(levelAt(DEFAULT_LEVELS, 249).level, 2);
  assert.equal(levelAt(DEFAULT_LEVELS, 250).level, 3);
  assert.equal(levelAt(DEFAULT_LEVELS, 450).level, 4);
  assert.equal(levelAt(DEFAULT_LEVELS, 700).level, 5);

  const mid = levelAt(DEFAULT_LEVELS, 175);
  assert.equal(mid.level, 2);
  assert.equal(mid.intoLevel, 75);
  assert.equal(mid.span, 150);
  assert.equal(mid.progress, 0.5);
  assert.equal(mid.toNext, 75);

  assert.equal(levelAt(DEFAULT_LEVELS, -50).level, 1);
  assert.equal(levelAt([], 500).level, 4);
});

test("the ladder extends past the configured levels with a growth formula", () => {
  const beyond = levelAt(DEFAULT_LEVELS, 5000);
  assert.ok(beyond.level > 5);
  assert.equal(beyond.nextLevelXp > beyond.currentLevelXp, true);
  assert.ok(beyond.toNext > 0);
});

test("custom ladders are supported and sorted", () => {
  const parsed = parseLevels([{ name: "Rookie", xp: 0 }, { name: "Pro", xp: 900 }, { name: "Rising", xp: 300 }]);
  assert.deepEqual(parsed.map(l => l.name), ["Rookie", "Rising", "Pro"]);
  assert.equal(levelAt(parsed, 300).name, "Rising");
  assert.deepEqual(parseLevels("not json"), DEFAULT_LEVELS);
  assert.deepEqual(parseLevels(null), DEFAULT_LEVELS);
});

test("levelsCrossed reports every level gained in one award", () => {
  assert.deepEqual(levelsCrossed(DEFAULT_LEVELS, 90, 260).map(l => l.level), [2, 3]);
  assert.deepEqual(levelsCrossed(DEFAULT_LEVELS, 300, 400), []);
  assert.deepEqual(levelsCrossed(DEFAULT_LEVELS, 0, 1000).map(l => l.level), [2, 3, 4, 5]);
});

test("achievements unlock from real statistics and never twice", () => {
  const stats = { completedLectures: 10, testsAttempted: 1, streak: 7, totalXp: 1200, perfectScores: 0 };
  const first = evaluateAchievements(DEFAULT_ACHIEVEMENTS, stats, []);
  const ids = first.earned;
  for (const expected of ["first_lecture", "lectures_10", "first_test", "streak_3", "streak_5", "streak_7", "xp_1000"]) {
    assert.ok(ids.includes(expected), expected);
  }
  assert.ok(!ids.includes("streak_30"));
  assert.ok(!ids.includes("perfect_score"));
  const second = evaluateAchievements(DEFAULT_ACHIEVEMENTS, stats, first.earned);
  assert.deepEqual(second.newly, []);
});

test("stored achievement rules survive a Sheets round-trip", () => {
  const serialised = serializableAchievements(DEFAULT_ACHIEVEMENTS);
  assert.ok(Array.isArray(serialised));
  const restored = mergeAchievements(JSON.stringify(serialised));
  const stats = { completedLectures: 1 };
  const result = evaluateAchievements(restored, stats, []);
  assert.ok(result.earned.includes("first_lecture"), "default rules are restored when the stored copy has no testable predicate");
  assert.deepEqual(mergeAchievements(null), DEFAULT_ACHIEVEMENTS);
  assert.equal(serializableAchievements("garbage"), null);
});

test("threshold-style custom rules are honoured", () => {
  const custom = [{ id: "night_owl", name: "Night Owl", description: "Study 100 minutes", icon: "moon", stat: "studyMinutes", threshold: 100 }];
  const restored = mergeAchievements(JSON.stringify(custom));
  assert.deepEqual(evaluateAchievements(restored, { studyMinutes: 120 }, []).newly, ["night_owl"]);
  assert.deepEqual(evaluateAchievements(restored, { studyMinutes: 40 }, []).newly, []);
});
