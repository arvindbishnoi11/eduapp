import { withApi, studentProfile, studentStats, ensureStudentRecord } from "../_lib/context.js";
import { levelAt, DEFAULT_LEVELS, DEFAULT_ACHIEVEMENTS, serializableAchievements } from "../_lib/levels.js";
import { visibleAdminSections, PERMISSION_CATEGORIES, PRESETS } from "../_lib/rbac.js";
import { DEFAULT_XP_RULES } from "../_lib/xp.js";

/**
 * GET /api/session
 * Resolves the signed-in user into a role-aware session object. The frontend
 * uses this as the single source of truth for navigation — it never decides
 * admin access on its own, and the server enforces every permission again.
 */
export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"], limit: { limit: 60, window: 60_000 } }, async ({ principal, repo }) => {
    // Warm both tabs with one batched read; ensureStudentRecord and the
    // settings lookups below then resolve from the isolate cache.
    await repo.allMany(["Students", "Settings"]);
    const row = await ensureStudentRecord(repo, principal);
    // Every setting lives in the same cached Settings tab — read them together
    // instead of making the browser wait through five sequential lookups.
    const [levelsSetting, achievementsSetting, xpRules, featureFlags] = await Promise.all([
      repo.getSettingJson("levels", null),
      repo.getSettingJson("achievements", null),
      repo.getSettingJson("xpRules", DEFAULT_XP_RULES),
      repo.getSettingJson("featureFlags", {
        leaderboard: true, achievements: true, xp: true, tests: true, feedback: true, banners: true, enrollment: true
      })
    ]);
    const ladder = Array.isArray(levelsSetting) && levelsSetting.length
      ? levelsSetting.map((l, i) => ({ level: i + 1, name: String(l.name || `Level ${i + 1}`), xp: Number(l.xp) || 0 }))
      : DEFAULT_LEVELS;
    const stats = studentStats(row);
    const achievements = serializableAchievements(achievementsSetting) ||
      DEFAULT_ACHIEVEMENTS.map(a => ({ id: a.id, name: a.name, description: a.description, icon: a.icon }));

    return {
      user: { uid: principal.uid, email: principal.email, name: principal.displayName },
      role: principal.role,
      isAdmin: principal.isAdmin,
      superAdmin: principal.superAdmin,
      suspended: principal.suspended,
      permissions: principal.permissions,
      adminSections: principal.isAdmin ? visibleAdminSections(principal) : [],
      permissionCatalog: principal.superAdmin ? PERMISSION_CATEGORIES : [],
      permissionPresets: principal.superAdmin ? PRESETS : [],
      profile: studentProfile(row, principal),
      stats,
      level: levelAt(ladder, stats.totalXp),
      levels: ladder,
      achievements,
      xpRules,
      featureFlags
    };
  });
