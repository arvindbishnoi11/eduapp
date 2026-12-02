/**
 * YouTube Data API v3 client.
 * The API key is read from the `YOUTUBE_API_KEY` Cloudflare secret — never from
 * the frontend bundle. Only metadata is fetched; videos are streamed by
 * YouTube's own embeddable player, never downloaded or re-hosted.
 */
import { badRequest } from "./http.js";
import { youtubeIdFromUrl, youtubePlaylistIdFromUrl, youtubeChannelIdFromUrl, isoDurationToSeconds } from "./validate.js";

const BASE = "https://www.googleapis.com/youtube/v3";

export function youtubeConfigured(cfg) { return Boolean(cfg.youtubeApiKey); }

async function call(cfg, endpoint, params) {
  const url = new URL(`${BASE}/${endpoint}`);
  url.searchParams.set("key", cfg.youtubeApiKey);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  const response = await fetch(url.toString(), { headers: { accept: "application/json" } });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw badRequest("YouTube returned an unreadable response.", "YOUTUBE_BAD_RESPONSE"); }
  if (!response.ok) {
    const reason = data.error?.errors?.[0]?.reason || data.error?.status || "UNKNOWN";
    const message = data.error?.message || "YouTube API request failed";
    if (reason === "quotaExceeded" || response.status === 403 && /quota/i.test(message)) {
      throw badRequest("YouTube API daily quota has been exhausted. Import again after the quota resets (midnight Pacific time) or use a project with a higher quota.", "YOUTUBE_QUOTA", { reason });
    }
    if (reason === "forbidden" || /not allowed|permission/i.test(message)) {
      throw badRequest(`YouTube refused this request (${reason}). Check that the YouTube Data API v3 is enabled for the project that owns YOUTUBE_API_KEY.`, "YOUTUBE_FORBIDDEN", { reason });
    }
    const err = badRequest(`YouTube API error (${reason}): ${message}`, "YOUTUBE_ERROR", { reason, status: response.status });
    throw err;
  }
  return data;
}

function mapVideo(item) {
  const snippet = item.snippet || {};
  const content = item.contentDetails || {};
  const stats = item.statistics || {};
  return {
    youtubeId: item.id || "",
    title: snippet.title || "Untitled video",
    description: snippet.description || "",
    thumbnail: bestThumbnail(snippet.thumbnails),
    channel: snippet.channelTitle || "",
    channelId: snippet.channelId || "",
    publishedAt: snippet.publishedAt || "",
    durationSec: isoDurationToSeconds(content.duration),
    durationLabel: content.duration || "",
    views: Number(stats.viewCount) || 0,
    tags: (snippet.tags || []).slice(0, 12),
    embeddable: true
  };
}

function bestThumbnail(thumbs) {
  if (!thumbs) return "";
  const order = ["maxres", "standard", "high", "medium", "default"];
  for (const key of order) if (thumbs[key]?.url) return thumbs[key].url;
  return "";
}

/** Fetch metadata for one video. */
export async function getVideo(cfg, urlOrId) {
  const id = youtubeIdFromUrl(urlOrId);
  if (!id) throw badRequest("That does not look like a YouTube video URL.", "YOUTUBE_INVALID_URL");
  const data = await call(cfg, "videos", { part: "snippet,contentDetails,statistics", id });
  const item = (data.items || [])[0];
  if (!item) {
    const unavailable = (data.items === undefined);
    throw badRequest(
      unavailable ? "YouTube returned no data for this video." : "This video is private, deleted, or not embeddable. Check the URL and try another video.",
      "YOUTUBE_NOT_FOUND"
    );
  }
  return { kind: "video", videos: [mapVideo(item)], quotaUsed: 1 };
}

/**
 * Fetch every video of a playlist, preserving playlist order, with pagination.
 * @param {object} cfg
 * @param {string} urlOrId
 * @param {{maxVideos?:number, includePrivate?:boolean}} options
 */
export async function getPlaylist(cfg, urlOrId, { maxVideos = 200, includePrivate = false } = {}) {
  const playlistId = youtubePlaylistIdFromUrl(urlOrId);
  if (!playlistId) throw badRequest("That does not look like a YouTube playlist URL.", "YOUTUBE_INVALID_PLAYLIST");
  const playlistMeta = await call(cfg, "playlists", { part: "snippet", id: playlistId });
  const playlist = (playlistMeta.items || [])[0];
  if (!playlist) throw badRequest("This playlist is private, deleted, or not accessible with the configured API key.", "YOUTUBE_PLAYLIST_NOT_FOUND");

  const items = [];
  let pageToken = "";
  let pages = 0;
  while (pageToken !== undefined && pages < 20 && items.length < maxVideos) {
    const page = await call(cfg, "playlistItems", {
      part: "snippet,contentDetails",
      playlistId, maxResults: 50, ...(pageToken ? { pageToken } : {})
    });
    for (const entry of page.items || []) {
      const videoId = entry.contentDetails?.videoId;
      if (!videoId) continue;
      const snippet = entry.snippet || {};
      if (!includePrivate && snippet.title === "Private video") { items.push({ youtubeId: videoId, unavailable: true, title: "Private video", position: entry.snippet?.position ?? items.length }); continue; }
      if (!includePrivate && snippet.title === "Deleted video") { items.push({ youtubeId: videoId, unavailable: true, title: "Deleted video", position: entry.snippet?.position ?? items.length }); continue; }
      items.push({ youtubeId: videoId, position: snippet.position ?? items.length, channel: snippet.channelTitle || "", publishedAt: snippet.publishedAt || "", title: snippet.title || "", description: snippet.description || "" });
    }
    pageToken = page.nextPageToken;
    pages++;
    if (pages >= 20) break;
  }

  // Batch-resolve full metadata (50 ids per request) to honour quota limits.
  const videos = [];
  for (let i = 0; i < items.length; i += 50) {
    const chunk = items.slice(i, i + 50).filter(it => !it.unavailable);
    if (!chunk.length) continue;
    const details = await call(cfg, "videos", { part: "snippet,contentDetails", id: chunk.map(c => c.youtubeId).join(",") });
    const byId = new Map((details.items || []).map(v => [v.id, v]));
    for (const entry of chunk) {
      const item = byId.get(entry.youtubeId);
      if (!item) { videos.push({ ...entry, unavailable: true, title: entry.title }); continue; }
      videos.push({ ...mapVideo(item), position: entry.position });
    }
  }
  videos.sort((a, b) => a.position - b.position);
  return {
    kind: "playlist",
    playlist: { id: playlistId, title: playlist.snippet?.title || "", description: playlist.snippet?.description || "", channel: playlist.snippet?.channelTitle || "", thumbnail: bestThumbnail(playlist.snippet?.thumbnails), itemCount: Number(playlist.contentDetails?.itemCount) || videos.length },
    videos,
    quotaUsed: 2 + Math.ceil(items.length / 50) + Math.max(0, Math.ceil(items.length / 50)),
    truncated: items.length >= maxVideos
  };
}

/** Uploads playlist of a channel (channel URL where supported). */
export async function getChannelUploads(cfg, urlOrId, options = {}) {
  const channelId = youtubeChannelIdFromUrl(urlOrId);
  if (!channelId) throw badRequest("Channel import needs a channel URL containing /channel/UC… (handle-only URLs are not supported).", "YOUTUBE_INVALID_CHANNEL");
  const data = await call(cfg, "channels", { part: "contentDetails,snippet", id: channelId });
  const channel = (data.items || [])[0];
  if (!channel) throw badRequest("That YouTube channel was not found or is not public.", "YOUTUBE_CHANNEL_NOT_FOUND");
  const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw badRequest("This channel has no public uploads playlist.", "YOUTUBE_NO_UPLOADS");
  const result = await getPlaylist(cfg, uploads, options);
  result.kind = "channel";
  result.channel = { id: channelId, title: channel.snippet?.title || "", thumbnail: bestThumbnail(channel.snippet?.thumbnails) };
  return result;
}

/** Multiple video URLs (one per line). Reports per-URL failures without aborting. */
export async function getManyVideos(cfg, urls) {
  const ids = [...new Set((urls || []).map(youtubeIdFromUrl).filter(Boolean))];
  const invalid = (urls || []).filter(u => u.trim() && !youtubeIdFromUrl(u));
  if (!ids.length) throw badRequest("No valid YouTube video URLs were found.", "YOUTUBE_INVALID_URL");
  const videos = [];
  for (let i = 0; i < ids.length; i += 50) {
    const details = await call(cfg, "videos", { part: "snippet,contentDetails", id: ids.slice(i, i + 50).join(",") });
    for (const item of details.items || []) videos.push(mapVideo(item));
  }
  return { kind: "multi", videos, invalid, quotaUsed: Math.ceil(ids.length / 50) };
}

/** Detect what kind of resource a pasted URL refers to. */
export function detectKind(input) {
  const raw = String(input || "").trim();
  if (!raw) return "unknown";
  if (youtubePlaylistIdFromUrl(raw)) return "playlist";
  if (youtubeChannelIdFromUrl(raw)) return "channel";
  if (youtubeIdFromUrl(raw)) return "video";
  if (raw.includes("\n") || raw.includes(",")) return "multi";
  return "unknown";
}
