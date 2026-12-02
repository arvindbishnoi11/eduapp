import { withApi, audit } from "../../_lib/context.js";
import { can, normalizePermissions, PRESETS as BUILTIN_PRESETS } from "../../_lib/rbac.js";
import { forbidden, badRequest } from "../../_lib/http.js";
import { cleanText, cleanMultiline, toBool } from "../../_lib/validate.js";
import { parseXpRules, DEFAULT_XP_RULES } from "../../_lib/xp.js";
import { DEFAULT_LEVELS, DEFAULT_ACHIEVEMENTS, serializableAchievements } from "../../_lib/levels.js";
import { LIMITS } from "../../_lib/ratelimit.js";
import { ALL_PERMISSIONS as ALL_PERMISSIONS_FOR_SETTINGS, PERMISSION_CATEGORIES as PERMISSION_CATEGORIES_FOR_SETTINGS } from "../../_lib/rbac.js";

const FEATURE_FLAGS = [
  { key: "leaderboard", label: "Leaderboard", description: "Show leaderboards to students" },
  { key: "achievements", label: "Achievements", description: "Show achievements and badges" },
  { key: "xp", label: "XP & levels", description: "Award XP for lecture watching" },
  { key: "tests", label: "Tests", description: "Show the test centre" },
  { key: "feedback", label: "Feedback", description: "Allow students to send feedback" },
  { key: "banners", label: "Banners", description: "Render promotional banners" },
  { key: "enrollment", label: "Batch enrolment", description: "Allow students to redeem codes / enrol" }
];

const HOMEPAGE_SECTIONS = [
  { id: "hero", label: "Hero", description: "Main headline and CTA" },
  { id: "featured_batches", label: "Featured batches", description: "Curated batch cards" },
  { id: "featured_series", label: "Featured series", description: "Curated lecture series" },
  { id: "popular_lectures", label: "Popular lectures", description: "Most watched lectures" },
  { id: "upcoming_tests", label: "Upcoming tests", description: "Next scheduled tests" },
  { id: "announcements", label: "Announcements", description: "Platform announcements" },
  { id: "banners", label: "Promotional banners", description: "Home hero banners" },
  { id: "resources", label: "Resources", description: "Free resources section" },
  { id: "cta", label: "Sign-up CTA", description: "Closing call to action" }
];

/**
 * GET /api/admin/settings   → current platform configuration (xpRules, levels,
 *                             achievements, feature flags, homepage sections, announcements)
 * PUT /api/admin/settings   → Super Admin only; updates configuration.
 */
export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"] }, async ({ repo, principal }) => {
    if (!can(principal, "analytics.view") && !principal.superAdmin) throw forbidden("Administrator access required.", "FORBIDDEN");
    return {
      editable: principal.superAdmin,
      xpRules: await repo.getSettingJson("xpRules", DEFAULT_XP_RULES),
      levels: await repo.getSettingJson("levels", DEFAULT_LEVELS),
      achievements: serializableAchievements(await repo.getSettingJson("achievements", null)) || DEFAULT_ACHIEVEMENTS.map(a => ({ id: a.id, name: a.name, description: a.description, icon: a.icon })),
      featureFlags: { ...Object.fromEntries(FEATURE_FLAGS.map(f => [f.key, true])), ...(await repo.getSettingJson("featureFlags", {})) },
      featureFlagCatalog: FEATURE_FLAGS,
      homepage: await repo.getSettingJson("homepage", {
        sections: HOMEPAGE_SECTIONS.map(s => ({ ...s, visible: true, order: 0 })),
        featuredBatchIds: [], featuredSeriesIds: [], announcement: ""
      }),
      homepageSectionCatalog: HOMEPAGE_SECTIONS,
      announcements: await repo.getSetting("announcements", ""),
      levelUpSound: toBool(await repo.getSetting("levelUpSound", "true"), true),
      celebration: toBool(await repo.getSetting("celebration", "true"), true),
      permissionPresets: await repo.getSettingJson("permissionPresets", {}),
      builtinPresets: BUILTIN_PRESETS,
      allPermissions: ALL_PERMISSIONS_FOR_SETTINGS,
      permissionCatalog: PERMISSION_CATEGORIES_FOR_SETTINGS
    };
  });

export const onRequestPut = (request, env) =>
  withApi(request, env, { methods: ["PUT"], limit: LIMITS.write }, async (ctx) => {
    const { repo, principal, body } = ctx;
    if (!principal.superAdmin) throw forbidden("Only the Super Admin can change platform settings.", "SUPER_ADMIN_ONLY");
    const changed = [];

    if (body.xpRules !== undefined) {
      const rules = parseXpRules(body.xpRules);
      if (rules.xpPerMinute < 0 || rules.dailyXpLimit < 50) throw badRequest("XP rules are out of range.", "VALIDATION");
      await repo.setSetting("xpRules", rules);
      changed.push("xpRules");
    }
    if (body.levels !== undefined) {
      const levels = Array.isArray(body.levels) ? body.levels : null;
      if (!levels || levels.length < 2) throw badRequest("Provide at least two levels with XP thresholds.", "VALIDATION");
      const cleaned = levels.slice(0, 60).map((l, i) => ({
        level: i + 1,
        name: cleanText(l.name, { max: 40 }) || `Level ${i + 1}`,
        xp: Math.max(0, Number(l.xp) || 0)
      })).sort((a, b) => a.xp - b.xp);
      await repo.setSetting("levels", cleaned);
      changed.push("levels");
    }
    if (body.achievements !== undefined) {
      const serialised = serializableAchievements(body.achievements);
      if (!serialised) throw badRequest("Achievements must be a list of rules.", "VALIDATION");
      await repo.setSetting("achievements", serialised);
      changed.push("achievements");
    }
    if (body.featureFlags !== undefined && typeof body.featureFlags === "object") {
      const current = await repo.getSettingJson("featureFlags", {});
      const next = { ...current };
      for (const flag of FEATURE_FLAGS) if (body.featureFlags[flag.key] !== undefined) next[flag.key] = Boolean(body.featureFlags[flag.key]);
      await repo.setSetting("featureFlags", next);
      changed.push("featureFlags");
    }
    if (body.homepage !== undefined && typeof body.homepage === "object") {
      const sections = Array.isArray(body.homepage.sections) ? body.homepage.sections.slice(0, 30).map((s, i) => ({
        id: cleanText(s.id, { max: 40 }), label: cleanText(s.label, { max: 60 }), visible: toBool(s.visible, true), order: Number(s.order) || i
      })) : [];
      await repo.setSetting("homepage", {
        sections,
        featuredBatchIds: Array.isArray(body.homepage.featuredBatchIds) ? body.homepage.featuredBatchIds.slice(0, 12).map(id => cleanText(id, { max: 64 })) : [],
        featuredSeriesIds: Array.isArray(body.homepage.featuredSeriesIds) ? body.homepage.featuredSeriesIds.slice(0, 12).map(id => cleanText(id, { max: 64 })) : [],
        announcement: cleanMultiline(body.homepage.announcement, { max: 1000 })
      });
      changed.push("homepage");
    }
    if (body.announcements !== undefined) {
      await repo.setSetting("announcements", cleanMultiline(body.announcements, { max: 2000 }));
      changed.push("announcements");
    }
    if (body.permissionPresets !== undefined && typeof body.permissionPresets === "object" && !Array.isArray(body.permissionPresets)) {
      const cleaned = {};
      for (const [name, list] of Object.entries(body.permissionPresets).slice(0, 30)) {
        const key = cleanText(name, { max: 40 });
        if (!key) continue;
        const permissions = normalizePermissions(Array.isArray(list) ? list : []);
        if (permissions.length) cleaned[key] = permissions;
      }
      await repo.setSetting("permissionPresets", cleaned);
      changed.push("permissionPresets");
    }
    if (body.levelUpSound !== undefined) { await repo.setSetting("levelUpSound", toBool(body.levelUpSound, true) ? "true" : "false"); changed.push("levelUpSound"); }
    if (body.celebration !== undefined) { await repo.setSetting("celebration", toBool(body.celebration, true) ? "true" : "false"); changed.push("celebration"); }

    if (!changed.length) throw badRequest("No recognised settings were provided.", "VALIDATION");
    await audit(repo, principal, "settings.update", { targetType: "settings", detail: { changed }, ip: ctx.ip });
    return { changed, settings: { xpRules: await repo.getSettingJson("xpRules", null), levels: await repo.getSettingJson("levels", null) } };
  });
