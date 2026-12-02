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
    const row = await ensureStudentRecord(repo, principal);
    const levelsSetting = await repo.getSettingJson("levels", null);
    const ladder = Array.isArray(levelsSetting) && levelsSetting.length
      ? levelsSetting.map((l, i) => ({ level: i + 1, name: String(l.name || `Level ${i + 1}`), xp: Number(l.xp) || 0 }))
      : DEFAULT_LEVELS;
    const stats = studentStats(row);
    const achievements = serializableAchievements(await repo.getSettingJson("achievements", null)) ||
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
      xpRules: await repo.getSettingJson("xpRules", DEFAULT_XP_RULES),
      featureFlags: await repo.getSettingJson("featureFlags", {
        leaderboard: true, achievements: true, xp: true, tests: true, feedback: true, banners: true, enrollment: true
      })
    };
  });
