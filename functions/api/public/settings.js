import { ok, errorResponse } from "../../_lib/http.js";
import { getConfig } from "../../_lib/env.js";
import { publicBatch, publicSeries, publicLecture, publicBanner } from "../../_lib/serialize.js";
import { studentCanSeeBatch, inWindow, matchesAudience } from "../../_lib/resources.js";

const DEFAULT_FLAGS = { leaderboard: true, achievements: true, xp: true, tests: true, feedback: true, banners: true, enrollment: true };

/**
 * GET /api/public/settings
 * Everything the signed-out marketing homepage needs. Public, published content
 * only — no user data, no draft records, no access codes, no secrets.
 */
export async function onRequestGet({ env }) {
  try {
    const cfg = getConfig(env);
    if (cfg.sheetJsonError) {
      return ok({
        configured: false,
        message: "Content storage is not configured yet, so the homepage shows built-in defaults.",
        featureFlags: DEFAULT_FLAGS, homepage: null, announcements: "",
        banners: [], batches: [], series: [], lectures: []
      });
    }
    const { googleAccessToken, createSheetsClient } = await import("../../_lib/sheets.js");
    const { Repo } = await import("../../_lib/repo.js");
    const token = await googleAccessToken(cfg.sheetJson);
    const repo = new Repo(createSheetsClient(token, cfg.sheetId), cfg.sheetId);
    await repo.ensureSchema();

    const now = Date.now();
    const access = { profile: { exam: "", level: "" }, isAdmin: false, enrolled: () => false };
    const batches = (await repo.all("Batches"))
      .filter(b => studentCanSeeBatch(b, access))
      .sort((a, b) => (Number(a.SortOrder) || 0) - (Number(b.SortOrder) || 0))
      .slice(0, 8)
      .map(b => publicBatch(b));
    const series = (await repo.all("Series"))
      .filter(s => String(s.Status).toLowerCase() === "published")
      .sort((a, b) => (Number(a.SortOrder) || 0) - (Number(b.SortOrder) || 0))
      .slice(0, 8)
      .map(s => publicSeries(s));
    const lectures = (await repo.all("Lectures"))
      .filter(l => String(l.Status).toLowerCase() === "published")
      .sort((a, b) => (Number(a.SortOrder) || 0) - (Number(b.SortOrder) || 0))
      .slice(0, 8)
      .map(l => publicLecture(l));
    const banners = (await repo.all("Banners"))
      .filter(b => String(b.Active).toLowerCase() !== "false")
      .filter(b => ["home_hero", "homepage"].includes(String(b.Placement || "").toLowerCase()))
      .filter(b => inWindow(b.StartDate, b.EndDate, now))
      .filter(b => matchesAudience(b.Audience, access, b.Exam, b.Class))
      .sort((a, b) => (Number(b.Priority) || 0) - (Number(a.Priority) || 0))
      .map(b => publicBanner(b));

    return ok({
      configured: true,
      featureFlags: await repo.getSettingJson("featureFlags", DEFAULT_FLAGS),
      homepage: await repo.getSettingJson("homepage", null),
      announcements: await repo.getSetting("announcements", ""),
      banners, batches, series, lectures
    });
  } catch (error) {
    return errorResponse(error);
  }
}
