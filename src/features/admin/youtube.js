/** Admin: YouTube Data API v3 import — two-step preview → select → save. Matches POST /api/youtube/import. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { toast } from "../../core/toast.js";
import { can } from "../../core/store.js";
import { pageHead, emptyState, badge, card, alertBox, field, thumbnail } from "../../core/format-extra.js";
import { fmtDateTime, fmtMinutes, fmtNumber } from "../../core/format.js";

const KINDS = [
  { id: "", label: "Auto-detect from URL", hint: "Paste any YouTube URL — we detect whether it is a video, playlist or channel." },
  { id: "video", label: "Single video", hint: "One watch, Shorts or youtu.be link." },
  { id: "playlist", label: "Playlist", hint: "Imports every video in a playlist, in playlist order." },
  { id: "channel", label: "Channel uploads (incl. Shorts)", hint: "Needs a channel URL containing /channel/UC… — @handle URLs are not accepted by the API without a lookup." },
  { id: "multi", label: "Multiple video URLs", hint: "Paste one URL per line." }
];

export async function renderAdminYoutube() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Content",
    title: "YouTube Import",
    subtitle: "Fetch video metadata with the YouTube Data API v3, review it, then save the ones you want as lectures. Your API key stays on the server as a Cloudflare secret."
  }));

  const [batchData, seriesData] = await Promise.all([
    api.get("/api/content/batches").catch(() => null),
    api.get("/api/content/series").catch(() => null)
  ]);
  const batches = batchData?.items || [];
  const series = seriesData?.items || [];

  // ---- API status (from diagnostics) ----
  const statusBody = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Checking YouTube API configuration…"));
  wrap.appendChild(card("", h("h3", { class: "mb-12", text: "API status" }), statusBody));
  api.get("/api/admin/diagnostics").then(diag => {
    clear(statusBody);
    const yt = diag.checks?.youtubeApi;
    if (yt?.ok) statusBody.appendChild(alertBox("YouTube Data API v3 is configured. Quota is spent only when you run a preview or import (1 unit per videos request, 1 unit per playlist page).", { tone: "success" }));
    else statusBody.appendChild(alertBox(`YouTube import is not configured yet. ${yt?.hint || "Add the secret YOUTUBE_API_KEY in Cloudflare Pages → Settings → Variables and secrets, then re-deploy."}`, { tone: "warning" }));
  }).catch(error => {
    clear(statusBody);
    statusBody.appendChild(alertBox(`Could not read diagnostics: ${error.message}`, { tone: "warning" }));
  });

  // ---- Step 1: source ----
  const kindSelect = h("select", { class: "select", "aria-label": "Source type" }, ...KINDS.map(k => h("option", { value: k.id, text: k.label })));
  const hint = h("p", { class: "muted small", text: KINDS[0].hint });
  kindSelect.addEventListener("change", () => { hint.textContent = (KINDS.find(k => k.id === kindSelect.value) || KINDS[0]).hint; });
  const kindField = field({ label: "Source type", input: kindSelect });
  kindField.appendChild(hint);
  const urlInput = h("textarea", { class: "textarea", rows: 3, placeholder: "https://www.youtube.com/watch?v=…   or   https://www.youtube.com/playlist?list=…   or   https://www.youtube.com/channel/UC…", style: "font-family:var(--font-mono);font-size:12px" });
  const maxVideos = h("input", { class: "input", type: "number", min: 1, max: 500, value: "200", "aria-label": "Maximum videos" });
  const previewBtn = h("button", { class: "btn btn-primary", type: "button" }, icon("search"), "Fetch metadata");

  const step1 = h("form", { class: "card stack gap-12", onsubmit: e => e.preventDefault() },
    h("div", { class: "row between gap-12", style: "flex-wrap:wrap" }, h("h3", { text: "1 · Source" }), badge("Read-only until you save", "badge-cyan")),
    kindField,
    field({ label: "YouTube URL, playlist URL or channel URL", input: urlInput, hint: "One URL per line for multiple videos." }),
    h("div", { class: "form-grid" }, field({ label: "Maximum videos", input: maxVideos, hint: "Up to 500 per import." })),
    h("div", { class: "row", style: "justify-content:flex-end" }, previewBtn)
  );
  previewBtn.addEventListener("click", preview);

  // ---- Step 2: review ----
  const previewBody = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Nothing fetched yet. Metadata appears here for review before anything is saved."));
  const step2 = card("", h("div", { class: "row between gap-12 mb-12", style: "flex-wrap:wrap" },
    h("h3", { text: "2 · Review" }),
    h("div", { class: "row gap-8" },
      h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => setAll(true) }, "Select new"),
      h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => setAll(false) }, "Clear")
    )
  ), previewBody);

  // ---- Step 3: save options ----
  const batchSelect = h("select", { class: "select" }, h("option", { value: "", text: "No batch" }), ...batches.map(b => h("option", { value: b.id, text: b.name })));
  const seriesSelect = h("select", { class: "select" }, h("option", { value: "", text: "No series" }), ...series.map(s => h("option", { value: s.id, text: s.title })));
  const teacherInput = h("input", { class: "input", placeholder: "Teacher name (optional)" });
  const subjectInput = h("input", { class: "input", placeholder: "Subject (optional)" });
  const chapterInput = h("input", { class: "input", placeholder: "Chapter (optional)" });
  const statusSelect = h("select", { class: "select" }, h("option", { value: "draft", text: "Import as drafts" }), h("option", { value: "published", text: "Import as published" }));
  const importBtn = h("button", { class: "btn btn-primary", type: "button", disabled: true }, icon("download"), "Import selected");
  const step3 = h("form", { class: "card stack gap-12", onsubmit: e => e.preventDefault() },
    h("h3", { text: "3 · Save as lectures" }),
    h("div", { class: "form-grid" },
      field({ label: "Series", input: seriesSelect, hint: "Playlist order becomes lecture order." }),
      field({ label: "Batch", input: batchSelect }),
      field({ label: "Teacher", input: teacherInput }),
      field({ label: "Subject", input: subjectInput }),
      field({ label: "Chapter", input: chapterInput }),
      field({ label: "Status", input: statusSelect })
    ),
    h("div", { class: "row", style: "justify-content:flex-end" }, importBtn)
  );
  importBtn.addEventListener("click", save);

  wrap.appendChild(h("div", { class: "split-2" },
    h("div", { class: "stack gap-16" }, step1, step3),
    h("div", { class: "stack gap-16" }, step2, card("card-accent",
      h("h3", { class: "mb-8", text: "How the import works" }),
      h("ul", { class: "checklist" },
        h("li", null, icon("check"), "Metadata is fetched on the server with your API key, which never reaches the browser."),
        h("li", null, icon("check"), "Videos already in the library (matched by YouTube video ID) are marked as duplicates and never re-imported."),
        h("li", null, icon("check"), "Playback uses the official YouTube IFrame API. Nothing is downloaded or re-hosted."),
        h("li", null, icon("check"), "Private, deleted or blocked videos are listed as unavailable instead of failing the whole import."),
        h("li", null, icon("check"), "Quota errors are reported honestly; imports resume after the daily quota resets (midnight Pacific time).")
      )
    ))
  ));

  let previewData = null;
  const selected = new Set();

  async function preview() {
    const url = urlInput.value.trim();
    if (!url) { toast.error("Paste a YouTube URL first."); return; }
    previewBtn.disabled = true;
    previewBtn.textContent = "Fetching…";
    clear(previewBody);
    previewBody.appendChild(h("p", { class: "muted small" }, "Contacting YouTube…"));
    try {
      previewData = await api.post("/api/youtube/import", {
        url, kind: kindSelect.value || undefined, maxVideos: Number(maxVideos.value) || 200
      });
      renderPreview();
    } catch (error) {
      previewData = null;
      clear(previewBody);
      previewBody.appendChild(alertBox(error.message, { tone: "danger" }));
      if (/quota/i.test(error.message)) previewBody.appendChild(alertBox("Daily quota exhausted. Imports resume automatically after midnight Pacific Time.", { tone: "warning" }));
    } finally {
      previewBtn.disabled = false;
      clear(previewBtn);
      previewBtn.append(icon("search"), document.createTextNode("Fetch metadata"));
    }
  }

  function renderPreview() {
    clear(previewBody);
    selected.clear();
    const videos = previewData.videos || [];
    const fresh = videos.filter(v => !v.duplicate && !v.unavailable);
    fresh.forEach(v => selected.add(v.youtubeId));
    importBtn.disabled = !fresh.length || !can("lectures.create");

    const summary = h("div", { class: "pill-row" },
      badge(`${videos.length} found`, "badge-cyan"),
      badge(`${fresh.length} new`, "badge-mint"),
      badge(`${videos.filter(v => v.duplicate).length} already in library`, "badge-amber"),
      badge(`${videos.filter(v => v.unavailable).length} unavailable`, "badge-rose"),
      badge(`${previewData.quotaUsed || 1} quota units`, ""),
      previewData.truncated ? badge("Truncated at limit", "badge-rose") : null
    );
    previewBody.appendChild(summary);
    if (previewData.playlist?.title) previewBody.appendChild(h("p", { class: "small muted", text: `Playlist: ${previewData.playlist.title}` }));
    if (previewData.channel?.title) previewBody.appendChild(h("p", { class: "small muted", text: `Channel: ${previewData.channel.title}` }));
    if (previewData.invalid?.length) previewBody.appendChild(alertBox(`${previewData.invalid.length} line(s) were not recognised as YouTube URLs and were skipped.`, { tone: "warning" }));
    if (!videos.length) {
      previewBody.appendChild(emptyState({ title: "No videos found", message: "Check the URL and try again.", iconName: "film" }));
      return;
    }
    for (const video of videos) {
      const checkbox = h("input", { type: "checkbox", "data-id": video.youtubeId, checked: selected.has(video.youtubeId), disabled: Boolean(video.duplicate || video.unavailable) });
      checkbox.addEventListener("change", () => { if (checkbox.checked) selected.add(video.youtubeId); else selected.delete(video.youtubeId); });
      previewBody.appendChild(h("div", { class: `import-row ${video.duplicate ? "dup" : ""} ${video.unavailable ? "off" : ""}`.trim() },
        checkbox,
        video.thumbnail ? thumbnail(video.thumbnail, { alt: "" }) : h("div", { class: "thumb-fallback" }, icon("film")),
        h("div", { class: "grow", style: "min-width:0" },
          h("b", { class: "clamp-2", text: video.title || "Untitled" }),
          h("div", { class: "tiny muted", text: [video.youtubeId, video.channel, video.durationSec ? fmtMinutes(video.durationSec / 60) : "", video.publishedAt ? fmtDateTime(video.publishedAt) : ""].filter(Boolean).join(" · ") }),
          video.duplicate ? badge("Already in library", "badge-amber") : video.unavailable ? badge("Unavailable (private/deleted/blocked)", "badge-rose") : null
        ),
        video.views ? h("span", { class: "tiny muted", text: `${fmtNumber(video.views)} views` }) : null
      ));
    }
  }

  function setAll(value) {
    for (const box of previewBody.querySelectorAll("input[type=checkbox]:not(:disabled)")) box.checked = value;
    selected.clear();
    for (const box of previewBody.querySelectorAll("input[type=checkbox]:not(:disabled)")) if (box.checked) selected.add(box.dataset.id);
    importBtn.disabled = !selected.size || !can("lectures.create");
  }

  async function save() {
    if (!previewData) return;
    if (!can("lectures.create")) { toast.error("You need lecture creation permission to import."); return; }
    if (!selected.size) { toast.error("Select at least one new video."); return; }
    importBtn.disabled = true;
    importBtn.textContent = "Importing…";
    try {
      const result = await api.post("/api/youtube/import", {
        url: urlInput.value.trim(),
        kind: previewData.kind,
        maxVideos: Number(maxVideos.value) || 200,
        save: {
          seriesId: seriesSelect.value || undefined,
          batchId: batchSelect.value || undefined,
          teacher: teacherInput.value.trim() || undefined,
          subject: subjectInput.value.trim() || undefined,
          chapter: chapterInput.value.trim() || undefined,
          status: statusSelect.value
        },
        selectedIds: [...selected]
      });
      toast.success(`Imported ${result.count || 0} lecture(s); ${result.duplicatesSkipped || 0} duplicate(s) skipped.`, { title: "Import complete" });
      await preview();
    } catch (error) {
      toast.error(error.message);
    } finally {
      importBtn.disabled = false;
      clear(importBtn);
      importBtn.append(icon("download"), document.createTextNode("Import selected"));
    }
  }

  return wrap;
}
