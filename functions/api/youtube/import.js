import { withApi, audit } from "../../_lib/context.js";
import { can } from "../../_lib/rbac.js";
import { badRequest, forbidden } from "../../_lib/http.js";
import { cleanText } from "../../_lib/validate.js";
import { getVideo, getPlaylist, getChannelUploads, getManyVideos, detectKind, youtubeConfigured } from "../../_lib/youtube.js";
import { LIMITS } from "../../_lib/ratelimit.js";
import { newId, safeUrl } from "../../_lib/validate.js";

/**
 * POST /api/youtube/import
 *   { url, kind?, save?: { seriesId, batchId, subject, chapter, teacher, exam, classLevel, status }, selectedIds?: [] }
 *
 * `save` omitted → metadata preview only (nothing written).
 * `save` present → creates lecture rows for the selected videos.
 */
export const onRequestPost = (request, env) =>
  withApi(request, env, { methods: ["POST"], limit: LIMITS.import, permission: "lectures.youtube" }, async (ctx) => {
    const { repo, principal, body, cfg } = ctx;
    if (!youtubeConfigured(cfg)) {
      throw badRequest("YouTube import is not configured. Add the YOUTUBE_API_KEY secret in Cloudflare Pages → Settings → Variables and secrets, then redeploy.", "YOUTUBE_NOT_CONFIGURED");
    }
    const url = cleanText(body.url, { max: 4000 });
    if (!url) throw badRequest("Paste a YouTube video, playlist or channel URL.", "VALIDATION");
    const kind = cleanText(body.kind, { max: 20 }) || detectKind(url);
    const maxVideos = Math.min(500, Number(body.maxVideos) || 200);

    let result;
    try {
      if (kind === "playlist") result = await getPlaylist(cfg, url, { maxVideos });
      else if (kind === "channel") result = await getChannelUploads(cfg, url, { maxVideos });
      else if (kind === "multi") result = await getManyVideos(cfg, url.split(/[\n,]+/));
      else if (kind === "video") result = await getVideo(cfg, url);
      else throw badRequest("That URL is not a YouTube video, playlist or /channel/UC… URL. Shorts and watch URLs are supported.", "YOUTUBE_INVALID_URL");
    } catch (e) {
      await audit(repo, principal, "youtube.import_failed", { targetType: "youtube", detail: { url: url.slice(0, 200), error: e.message }, ip: ctx.ip });
      throw e;
    }

    // Duplicate detection against existing lectures.
    const existing = await repo.all("Lectures");
    const existingIds = new Set(existing.map(l => String(l.YouTubeId || "").trim()).filter(Boolean));
    const videos = (result.videos || []).map(v => ({ ...v, duplicate: existingIds.has(v.youtubeId) }));

    const save = body.save;
    if (!save) {
      return {
        kind: result.kind,
        playlist: result.playlist || null,
        channel: result.channel || null,
        videos,
        invalid: result.invalid || [],
        quotaUsed: result.quotaUsed || 1,
        truncated: Boolean(result.truncated),
        saved: 0
      };
    }

    if (!can(principal, "lectures.create")) throw forbidden("You need lecture creation permission to import videos.", "FORBIDDEN");
    const selected = Array.isArray(body.selectedIds) && body.selectedIds.length
      ? new Set(body.selectedIds.map(String))
      : null;
    const toImport = videos.filter(v => !v.unavailable && !v.duplicate && (!selected || selected.has(v.youtubeId)));
    if (!toImport.length) throw badRequest("No videos selected, or every selected video is already in your library.", "YOUTUBE_NOTHING_TO_IMPORT");

    const seriesId = cleanText(save.seriesId, { max: 64 });
    const batchId = cleanText(save.batchId, { max: 64 });
    const status = ["draft", "published"].includes(String(save.status)) ? String(save.status) : "draft";
    const created = [];
    let order = Number(save.sortOrder) || 0;
    let number = Number(save.startNumber) || 1;

    for (const video of toImport) {
      const record = await repo.put("Lectures", {
        ID: newId("lec"),
        SeriesId: seriesId,
        BatchId: batchId,
        Title: (video.title || "Untitled lecture").slice(0, 200),
        YouTubeId: video.youtubeId,
        URL: `https://www.youtube.com/watch?v=${video.youtubeId}`,
        Description: String(video.description || "").slice(0, 8000),
        Thumbnail: safeUrl(video.thumbnail, "Thumbnail"),
        DurationSec: String(video.durationSec || 0),
        Teacher: cleanText(save.teacher, { max: 80 }),
        Subject: cleanText(save.subject, { max: 80 }),
        Chapter: cleanText(save.chapter, { max: 120 }),
        Number: String(number++),
        Status: status,
        XPRate: "",
        Resources: "",
        SortOrder: String(order++),
        PublishedAt: status === "published" ? new Date().toISOString() : "",
        Source: "youtube-import"
      });
      created.push(record);
    }

    await audit(repo, principal, "youtube.import", {
      targetType: "series", targetId: seriesId || batchId,
      detail: { kind: result.kind, requested: videos.length, imported: created.length, skippedDuplicates: videos.filter(v => v.duplicate).length },
      ip: ctx.ip
    });

    return {
      kind: result.kind,
      imported: created.map(c => ({ id: c.ID, title: c.Title, youtubeId: c.YouTubeId })),
      count: created.length,
      duplicatesSkipped: videos.filter(v => v.duplicate).length,
      unavailable: videos.filter(v => v.unavailable).length,
      quotaUsed: result.quotaUsed || 1
    };
  });
