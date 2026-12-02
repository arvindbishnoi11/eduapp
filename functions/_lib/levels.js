/**
 * Level progression. Pure logic, configurable through platform Settings.
 *
 * Default ladder: 0, 100, 250, 450, 700 XP — then a growth formula:
 *   next = previous + 250 + (level - 5) * 50
 */

export const DEFAULT_LEVELS = [
  { level: 1, name: "Beginner", xp: 0 },
  { level: 2, name: "Explorer", xp: 100 },
  { level: 3, name: "Learner", xp: 250 },
  { level: 4, name: "Scholar", xp: 450 },
  { level: 5, name: "Achiever", xp: 700 }
];

export const LEVEL_GROWTH_BASE = 250;
export const LEVEL_GROWTH_STEP = 50;

/** Parse a stored level configuration (array of {level,name,xp}) or null for defaults. */
export function parseLevels(raw) {
  if (!raw) return DEFAULT_LEVELS;
  let list = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw); } catch { return DEFAULT_LEVELS; }
  }
  if (!Array.isArray(list) || !list.length) return DEFAULT_LEVELS;
  const levels = list
    .map((item, index) => ({
      level: Number(item?.level) || index + 1,
      name: String(item?.name || `Level ${index + 1}`).slice(0, 40),
      xp: Math.max(0, Number(item?.xp) || 0)
    }))
    .sort((a, b) => a.xp - b.xp);
  if (levels[0].xp > 0) levels.unshift({ level: 1, name: levels[0].name, xp: 0 });
  return levels.map((l, i) => ({ ...l, level: i + 1 }));
}

/** Extend a ladder indefinitely with the growth formula. */
export function levelAt(levels, totalXp) {
  const xp = Math.max(0, Number(totalXp) || 0);
  const ladder = levels.length ? levels : DEFAULT_LEVELS;
  let current = ladder[0];
  let next = null;
  for (let i = 0; i < ladder.length; i++) {
    if (xp >= ladder[i].xp) current = ladder[i];
    else { next = ladder[i]; break; }
  }
  if (!next) {
    // Grow the ladder indefinitely with the documented formula:
    //   next = previous + LEVEL_GROWTH_BASE + max(0, level - 5) * LEVEL_GROWTH_STEP
    let cursor = ladder[ladder.length - 1];
    let candidate = projectedLevel(cursor);
    let guard = 0;
    while (xp >= candidate.xp && guard++ < 1000) {
      current = candidate;
      cursor = candidate;
      candidate = projectedLevel(cursor);
    }
    next = candidate;
  }
  const span = Math.max(1, next.xp - current.xp);
  return {
    level: current.level,
    name: current.name,
    xp,
    currentLevelXp: current.xp,
    nextLevelXp: next.xp,
    nextLevelName: next.name,
    intoLevel: xp - current.xp,
    span,
    progress: Math.min(1, Math.max(0, (xp - current.xp) / span)),
    toNext: Math.max(0, next.xp - xp)
  };
}

function projectedLevel(previous) {
  return {
    level: previous.level + 1,
    name: `Level ${previous.level + 1}`,
    xp: previous.xp + LEVEL_GROWTH_BASE + Math.max(0, previous.level - 5) * LEVEL_GROWTH_STEP,
    projected: true
  };
}

/** All levels crossed when moving from `beforeXp` to `afterXp`. */
export function levelsCrossed(levels, beforeXp, afterXp) {
  const ladder = levels.length ? levels : DEFAULT_LEVELS;
  return ladder.filter(l => l.xp > (Number(beforeXp) || 0) && l.xp <= (Number(afterXp) || 0));
}

/**
 * Achievement rules. Configurable via Settings (JSON array with the same shape).
 * `check` receives the student's aggregate stats and returns true when earned.
 */
export const DEFAULT_ACHIEVEMENTS = [
  { id: "first_lecture", name: "First Steps", description: "Complete your first lecture", icon: "play", check: s => s.completedLectures >= 1 },
  { id: "lectures_10", name: "Ten Down", description: "Complete 10 lectures", icon: "layers", check: s => s.completedLectures >= 10 },
  { id: "lectures_50", name: "Deep Diver", description: "Complete 50 lectures", icon: "layers", check: s => s.completedLectures >= 50 },
  { id: "first_test", name: "Exam Debut", description: "Submit your first test", icon: "clipboard", check: s => s.testsAttempted >= 1 },
  { id: "streak_3", name: "Warming Up", description: "3-day study streak", icon: "flame", check: s => s.streak >= 3 },
  { id: "streak_5", name: "Consistent", description: "5-day study streak", icon: "flame", check: s => s.streak >= 5 },
  { id: "streak_7", name: "One Strong Week", description: "7-day study streak", icon: "flame", check: s => s.streak >= 7 },
  { id: "streak_30", name: "Unstoppable", description: "30-day study streak", icon: "flame", check: s => s.streak >= 30 },
  { id: "xp_1000", name: "Kiloxp", description: "Earn 1,000 XP", icon: "bolt", check: s => s.totalXp >= 1000 },
  { id: "xp_5000", name: "High Voltage", description: "Earn 5,000 XP", icon: "bolt", check: s => s.totalXp >= 5000 },
  { id: "perfect_score", name: "Flawless", description: "Score 100% in a test", icon: "trophy", check: s => s.perfectScores >= 1 }
];

/** Evaluate achievements for a stats snapshot. Returns ids newly earned. */
export function evaluateAchievements(achievements, stats, alreadyEarned = []) {
  const earned = new Set(alreadyEarned);
  const list = Array.isArray(achievements) && achievements.length ? achievements : DEFAULT_ACHIEVEMENTS;
  const newly = [];
  for (const rule of list) {
    if (!rule || !rule.id || earned.has(rule.id)) continue;
    let hit = false;
    try {
      hit = typeof rule.check === "function" ? Boolean(rule.check(stats)) : testThreshold(rule, stats);
    } catch { hit = false; }
    if (hit) { earned.add(rule.id); newly.push(rule.id); }
  }
  return { earned: [...earned], newly };
}

/** Supports stored (serialised) rules that only declare a stat + threshold. */
function testThreshold(rule, stats) {
  if (!rule.stat || rule.threshold === undefined) return false;
  return (Number(stats[rule.stat]) || 0) >= Number(rule.threshold);
}

/** Serialise rule list for storage in Google Sheets (functions are dropped). */
export function serializableAchievements(raw) {
  if (!raw) return null;
  let list = raw;
  if (typeof raw === "string") { try { list = JSON.parse(raw); } catch { return null; } }
  if (!Array.isArray(list)) return null;
  return list.map(r => ({ id: r.id, name: r.name, description: r.description, icon: r.icon, stat: r.stat, threshold: r.threshold }));
}

/**
 * Rebuild rule predicates from a stored (serialised) list. A stored rule that
 * declares `stat` + `threshold` gets a generated predicate; otherwise the
 * built-in predicate for the same id is reused, so defaults keep working after
 * a round-trip through Google Sheets.
 */
export function mergeAchievements(stored) {
  const list = serializableAchievements(stored);
  const byId = new Map(DEFAULT_ACHIEVEMENTS.map(r => [r.id, r]));
  if (!list) return DEFAULT_ACHIEVEMENTS;
  return list.map(r => {
    const fallback = byId.get(r.id);
    return {
      id: r.id, name: r.name, description: r.description, icon: r.icon,
      stat: r.stat, threshold: r.threshold,
      check: r.stat && r.threshold !== undefined
        ? (s => (Number(s[r.stat]) || 0) >= Number(r.threshold))
        : (fallback ? fallback.check : null)
    };
  });
}
