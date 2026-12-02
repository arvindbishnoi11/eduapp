/**
 * Lecture watch page: YouTube IFrame player, resume, progress tracking and the
 * XP heartbeat.
 *
 * The browser only *reports* player state and position. Every XP decision is
 * made by the server, which rejects paused playback, seeks, replays, impossible
 * watch rates and anything beyond the daily cap.
 */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { toast } from "../../core/toast.js";
import { levelUpModal, floatXp, levelUpSoundEnabled } from "../../core/anim.js";
import { patchSession, stats as statsState, levelInfo } from "../../core/store.js";
import {
  pageHead, emptyState, card, badge, thumbnail, tabs, alertBox
} from "../../core/format-extra.js";
import { fmtDuration, fmtDateTime, fmtNumber } from "../../core/format.js";
import { HEARTBEAT_INTERVAL_MS } from "../../config.js";
import { lectureRow } from "./library.js";

let apiPromise = null;
function loadYouTubeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT); };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => reject(new Error("Could not load the YouTube player. Check your connection or ad blocker."));
    document.head.appendChild(script);
    setTimeout(() => reject(new Error("The YouTube player took too long to load.")), 15000);
  });
  return apiPromise;
}

export async function renderWatch({ params }) {
  const wrap = h("div", { class: "stack gap-16" });
  let lecture;
  try {
    const data = await api.get(`/api/content/lectures/${params.id}`);
    lecture = data.item;
  } catch (error) {
    wrap.appendChild(emptyState({
      title: error.status === 404 ? "Lecture not available" : "Could not load this lecture",
      message: error.status === 404 ? "It may be unpublished, or it belongs to a batch you are not enrolled in." : error.message,
      error: true, iconName: "lock",
      action: h("a", { class: "btn btn-soft btn-sm", href: "/lectures" }, icon("arrow-left"), "All lectures")
    }));
    return wrap;
  }

  if (!lecture.youtubeId) {
    wrap.appendChild(emptyState({ title: "This lecture has no video", message: "Ask your teacher to attach a YouTube link to this lecture.", iconName: "video" }));
    return wrap;
  }

  // Series navigation (previous / next) — best effort, never blocks playback.
  let siblings = [];
  try {
    if (lecture.seriesId) {
      const res = await api.get("/api/content/lectures", { seriesId: lecture.seriesId, limit: 200 });
      siblings = res.items || [];
    }
  } catch { /* navigation is optional */ }
  const index = siblings.findIndex(s => s.id === lecture.id);
  const previous = index > 0 ? siblings[index - 1] : null;
  const next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null;

  // ---------------------------------------------------------------- player
  const playerHost = h("div", { id: "yt-player" });
  const shell = h("div", { class: "player-shell" }, playerHost);
  const overlay = h("div", { class: "player-overlay", role: "button", tabindex: "0", "aria-label": "Play lecture" },
    h("div", { class: "play-big" }, icon("play"))
  );
  shell.appendChild(overlay);
  const playFallback = h("div", { class: "alert alert-warn hidden", style: "margin-top:12px" }, icon("alert"),
    h("div", { text: "Your browser blocked autoplay. Press play to start the lecture." }));

  const xpValue = h("b", { text: "0" });
  const xpPending = h("small", { text: "0s to next XP" });
  const xpMeter = h("div", { class: "xp-meter" },
    icon("bolt"),
    h("div", { class: "grow" },
      h("div", { class: "row between gap-8" }, h("span", { class: "tiny muted", text: "XP this session" }), xpValue),
      h("div", { class: "progress thin mt-8" }, h("span", { id: "xp-progress", style: "width:0%" }))
    ),
    xpPending
  );

  const progressLabel = h("span", { class: "tiny muted", text: "Not started" });
  const progressBar = h("div", { class: "progress thin mt-8" }, h("span", { style: "width:0%" }));

  let cleanupFunctions = [];
  wrap.__cleanup = () => cleanupFunctions.forEach(fn => { try { fn(); } catch { /* ignore */ } });

  wrap.appendChild(h("div", null,
    h("a", { class: "text-link tiny", href: lecture.seriesId ? `/series/${lecture.seriesId}` : lecture.batchId ? `/batches/${lecture.batchId}` : "/lectures" },
      icon("arrow-left"), "Back to series")
  ));

  const layout = h("div", { class: "watch-layout" },
    h("div", { class: "stack gap-12", style: "min-width:0" },
      shell,
      playFallback,
      h("div", { class: "row between gap-12", style: "flex-wrap:wrap" },
        progressLabel,
        h("div", { class: "row gap-8", style: "flex-wrap:wrap" },
          previous ? h("a", { class: "btn btn-soft btn-sm", href: `/lecture/${previous.id}` }, icon("chevron-left"), "Previous") : null,
          next ? h("a", { class: "btn btn-primary btn-sm", href: `/lecture/${next.id}` }, "Next lecture", icon("chevron-right")) : null
        )
      ),
      progressBar,
      h("div", { class: "stack gap-8" },
        h("h1", { style: "font-size:clamp(1.2rem,1rem+.9vw,1.6rem)", text: lecture.title }),
        h("div", { class: "watch-meta" },
          lecture.subject ? badge(lecture.subject, "badge-violet") : null,
          lecture.chapter ? h("span", { class: "row gap-4" }, icon("book", { size: 14 }), lecture.chapter) : null,
          lecture.teacher ? h("span", { class: "row gap-4" }, icon("user", { size: 14 }), lecture.teacher) : null,
          lecture.durationSec ? h("span", { class: "row gap-4" }, icon("clock", { size: 14 }), fmtDuration(lecture.durationSec)) : null,
          lecture.progress?.updatedAt ? h("span", { class: "row gap-4" }, icon("history", { size: 14 }), `Last watched ${fmtDateTime(lecture.progress.updatedAt)}`) : null
        )
      ),
      xpMeter
    ),
    h("aside", { class: "stack gap-12 sticky-aside" }, panelTabs(lecture), playlistPanel(siblings, lecture))
  );

  wrap.appendChild(layout);

  // ------------------------------------------------------------- player init
  let player = null;
  let heartbeatTimer = null;
  let sessionXp = 0;
  const savedPosition = Number(lecture.progress?.positionSec) || 0;

  try {
    const YT = await loadYouTubeApi();
    player = new YT.Player(playerHost, {
      videoId: lecture.youtubeId,
      playerVars: {
        rel: 0, modestbranding: 1, playsinline: 1,
        start: Math.floor(savedPosition > 3 ? savedPosition : 0),
        origin: location.origin
      },
      events: {
        onReady: event => {
          const duration = event.target.getDuration?.() || lecture.durationSec || 0;
          if (duration) lecture.durationSec = duration;
          // Try to autoplay; browsers that block it leave the overlay visible.
          try { event.target.playVideo(); } catch { /* blocked */ }
          setTimeout(() => {
            try {
              const state = event.target.getPlayerState?.();
              if (state !== YT.PlayerState.PLAYING && state !== YT.PlayerState.BUFFERING) {
                overlay.classList.remove("hidden");
                playFallback.classList.remove("hidden");
              } else {
                overlay.classList.add("hidden");
                playFallback.classList.add("hidden");
              }
            } catch { overlay.classList.remove("hidden"); }
          }, 1400);
          startHeartbeat();
        },
        onStateChange: event => {
          if (event.data === YT.PlayerState.PLAYING) {
            overlay.classList.add("hidden");
            playFallback.classList.add("hidden");
          }
          if (event.data === YT.PlayerState.ENDED) {
            sendHeartbeat(true);
            if (next) toast.info("Lecture finished — the next one is one click away.");
          }
          updateProgressBar();
        }
      }
    });
  } catch (error) {
    clear(shell);
    shell.appendChild(h("div", { class: "empty", style: "border:0;background:#000;color:#cbd5e1" },
      h("div", { class: "empty-icon", style: "background:rgba(255,255,255,.08);color:#fca5a5" }, icon("alert", { size: 22 })),
      h("b", { style: "color:#fff", text: "Player unavailable" }),
      h("p", { style: "color:#94a3b8", text: error.message }),
      h("a", { class: "btn btn-soft btn-sm", href: `https://www.youtube.com/watch?v=${lecture.youtubeId}`, target: "_blank", rel: "noopener noreferrer" }, "Open on YouTube", icon("external"))
    ));
  }

  overlay.addEventListener("click", () => {
    try { player?.playVideo?.(); } catch { /* ignore */ }
    overlay.classList.add("hidden");
  });
  overlay.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); overlay.click(); } });

  function currentPosition() {
    try { return Number(player?.getCurrentTime?.()) || 0; } catch { return 0; }
  }
  function currentDuration() {
    try { return Number(player?.getDuration?.()) || lecture.durationSec || 0; } catch { return lecture.durationSec || 0; }
  }
  function currentState() {
    try { return Number(player?.getPlayerState?.()); } catch { return -1; }
  }

  function updateProgressBar() {
    const duration = currentDuration();
    const position = currentPosition();
    const pct = duration ? Math.min(100, Math.round(position / duration * 100)) : 0;
    progressBar.firstElementChild.style.width = `${pct}%`;
    progressLabel.textContent = duration ? `${fmtDuration(position)} / ${fmtDuration(duration)}` : "Loading duration…";
  }

  function startHeartbeat() {
    if (heartbeatTimer) return;
    heartbeatTimer = setInterval(() => sendHeartbeat(false), HEARTBEAT_INTERVAL_MS);
    updateProgressBar();
    cleanupFunctions.push(() => clearInterval(heartbeatTimer));
  }

  async function sendHeartbeat(final) {
    if (!player) return;
    const state = currentState();
    if (!final && state !== 1 && state !== 3) { updateProgressBar(); return; }
    try {
      const result = await api.post("/api/progress/heartbeat", {
        lectureId: lecture.id,
        playerState: state,
        positionSec: Math.round(currentPosition()),
        durationSec: Math.round(currentDuration())
      });
      applyXp(result);
      updateProgressBar();
    } catch (error) {
      if (error.status === 404) {
        clearInterval(heartbeatTimer);
        toast.error("This lecture is no longer available.");
      }
      // Other heartbeat failures are silent — the next beat retries.
    }
  }

  function applyXp(result) {
    if (!result) return;
    if (result.xpGained > 0) {
      sessionXp += result.xpGained;
      xpValue.textContent = `+${fmtNumber(sessionXp)} XP`;
      xpValue.style.color = "var(--mint)";
      const rect = xpMeter.getBoundingClientRect();
      floatXp(`+${result.xpGained} XP`, rect.left + 60, rect.top);
      patchSession({ stats: { ...statsState(), totalXp: result.totalXp, streak: result.streak }, level: result.level });
      if (result.streakChanged) toast.success(`Streak: ${result.streak} day${result.streak === 1 ? "" : "s"}. Keep it going!`, { title: "Streak updated" });
      for (const achievement of result.newAchievements || []) {
        toast.success(achievement.description || achievement.name, { title: `Achievement unlocked: ${achievement.name}` });
      }
      if (result.levelUp) {
        levelUpModal({
          level: result.level.level,
          levelName: result.level.name,
          xp: result.totalXp,
          soundEnabled: levelUpSoundEnabled()
        });
      }
    }
    if (result.pendingSeconds !== undefined) {
      const secondsToXp = 60 - (result.pendingSeconds % 60);
      xpPending.textContent = result.xpPerMinute > 0 ? `${secondsToXp}s to next XP` : "No XP for this lecture";
      const bar = document.getElementById("xp-progress");
      if (bar) bar.style.width = `${Math.round((result.pendingSeconds % 60) / 60 * 100)}%`;
    }
    if (result.dailyXpLimit && result.dailyXp >= result.dailyXpLimit) {
      xpPending.textContent = "Daily XP limit reached";
    }
  }

  // Save the resume point when leaving the page.
  const onPageHide = () => { sendHeartbeat(true); };
  window.addEventListener("pagehide", onPageHide);
  cleanupFunctions.push(() => window.removeEventListener("pagehide", onPageHide));
  cleanupFunctions.push(() => { try { player?.destroy?.(); } catch { /* ignore */ } });

  return wrap;
}

/* ------------------------------------------------------------------ panels */

function panelTabs(lecture) {
  const descriptionPanel = h("div", { class: "tab-panel" },
    lecture.description
      ? h("p", { class: "muted small", style: "white-space:pre-line", text: lecture.description })
      : h("p", { class: "muted small", text: "No description was provided for this lecture." }),
    lecture.publishedAt ? h("p", { class: "tiny faint mt-8", text: `Published ${fmtDateTime(lecture.publishedAt)}` }) : null
  );

  const notesArea = h("textarea", { class: "textarea notes-area", placeholder: "Write your own notes for this lecture. Saved to your account and synced across devices.", "aria-label": "Lecture notes" });
  const saveState = h("span", { class: "tiny muted", text: "" });
  const saveButton = h("button", { class: "btn btn-soft btn-sm", type: "button" }, icon("check"), "Save notes");
  const notesPanel = h("div", { class: "tab-panel stack gap-8" },
    notesArea,
    h("div", { class: "row between gap-8" }, saveState, saveButton)
  );

  const resourcesPanel = h("div", { class: "tab-panel stack gap-8" },
    lecture.resources
      ? lecture.resources.split("\n").map(line => line.trim()).filter(Boolean).map(line => {
        const [label, url] = line.includes("|") ? line.split("|") : [line, line];
        const href = url?.trim() || "";
        const safe = href.startsWith("/") || /^https?:\/\//i.test(href);
        return h(safe ? "a" : "div", safe ? { class: "resource-link", href, target: href.startsWith("http") ? "_blank" : undefined, rel: "noopener noreferrer" } : { class: "resource-link" },
          icon("file"), h("span", { class: "grow", text: label.trim() }), safe ? icon("external", { size: 14 }) : null);
      })
      : h("p", { class: "muted small", text: "No resources attached to this lecture yet." })
  );

  const bookmarkButton = h("button", { class: "btn btn-soft btn-sm", type: "button" }, icon("bookmark"), "Bookmark");
  const reportButton = h("a", { class: "btn btn-ghost btn-sm", href: `/feedback?category=${encodeURIComponent("Video not playing")}&lectureId=${lecture.id}` }, icon("flag"), "Report issue");
  const actionsPanel = h("div", { class: "tab-panel stack gap-12" },
    h("div", { class: "row gap-8", style: "flex-wrap:wrap" }, bookmarkButton, reportButton),
    h("div", { class: "alert alert-info" }, icon("info"),
      h("div", { class: "small", text: "XP is awarded at 5 XP per minute of verified playback. Pausing, seeking or leaving the tab pauses your XP — refreshing the page never duplicates it." }))
  );

  const panels = { description: descriptionPanel, notes: notesPanel, resources: resourcesPanel, actions: actionsPanel };
  const tabBar = tabs([
    { id: "description", label: "Description" }, { id: "notes", label: "Notes" },
    { id: "resources", label: "Resources" }, { id: "actions", label: "More" }
  ], { underline: true, onChange: item => {
    Object.entries(panels).forEach(([key, el]) => { el.hidden = key !== item.id; });
  }});
  Object.entries(panels).forEach(([key, el]) => { el.hidden = key !== "description"; });

  const container = h("div", { class: "card", style: "padding:14px" }, tabBar, h("div", { class: "mt-16" }, ...Object.values(panels)));

  // Load + save notes
  api.get("/api/content/notes", { lectureId: lecture.id })
    .then(data => {
      const note = (data.items || [])[0];
      if (note?.notes) { notesArea.value = note.notes; saveState.textContent = note.updatedAt ? `Saved ${fmtDateTime(note.updatedAt)}` : ""; }
    })
    .catch(() => { /* notes are optional */ });

  let saveTimer;
  notesArea.addEventListener("input", () => {
    saveState.textContent = "Unsaved changes…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveNotes(true), 1800);
  });
  async function saveNotes(autosave) {
    try {
      await api.post("/api/content/notes", { lectureId: lecture.id, notes: notesArea.value });
      saveState.textContent = autosave ? `Autosaved ${new Date().toLocaleTimeString()}` : "Saved";
    } catch (error) {
      saveState.textContent = "Could not save notes";
      if (!autosave) toast.error(error.message);
    }
  }
  saveButton.addEventListener("click", () => saveNotes(false));

  // Bookmark state
  api.get("/api/content/bookmarks")
    .then(data => {
      const saved = (data.items || []).some(b => b.lectureId === lecture.id);
      paintBookmark(saved);
    })
    .catch(() => {});
  function paintBookmark(saved) {
    bookmarkButton.replaceChildren(icon("bookmark"), document.createTextNode(saved ? " Bookmarked" : " Bookmark"));
    bookmarkButton.classList.toggle("btn-primary", saved);
    bookmarkButton.classList.toggle("btn-soft", !saved);
  }
  bookmarkButton.addEventListener("click", async () => {
    try {
      const result = await api.post("/api/content/bookmarks", { lectureId: lecture.id });
      paintBookmark(Boolean(result.bookmarked));
      toast.success(result.bookmarked ? "Lecture bookmarked." : "Bookmark removed.");
    } catch (error) { toast.error(error.message); }
  });

  return container;
}

function playlistPanel(siblings, lecture) {
  if (!siblings.length) return h("div");
  return card("",
    h("div", { class: "panel-title" }, h("div", null, h("h3", { text: "In this series" }), h("p", { text: `${siblings.length} lectures` }))),
    h("div", { style: "max-height:420px;overflow-y:auto" }, ...siblings.map(item => lectureRow(item, { active: item.id === lecture.id })))
  );
}

export { pageHead, alertBox, thumbnail, clear, levelInfo };
