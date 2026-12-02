/** Personalised student dashboard — every number comes from the backend. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { profile, stats, levelInfo, state } from "../../core/store.js";
import {
  pageHead, statCard, emptyState, card, badge, avatar, progressBar, sectionHead, skeletonCards, alertBox, thumbnail
} from "../../core/format-extra.js";
import { fmtDuration, fmtMinutes, fmtNumber, fmtDateTime, fmtRelative, greeting, initials, countdown } from "../../core/format.js";
import { animateCounter, revealOnScroll } from "../../core/anim.js";

export async function renderDashboard() {
  const p = profile();
  const s = stats();
  const lvl = levelInfo();

  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Your personal space",
    title: greeting(p?.name),
    subtitle: `${p?.exam || "Choose your exam"} · ${p?.level || "Choose your class"}${p?.targetYear ? ` · Target ${p.targetYear}` : ""} — keep showing up, progress compounds.`
  }));

  wrap.appendChild(welcomeBanner(p, s, lvl));

  const statsRow = h("div", { class: "stat-grid" },
    statCard({ label: "Learning time", value: fmtMinutes(s?.studyMinutes || 0), sub: "Eligible lecture minutes", iconName: "clock" }),
    statCard({ label: "Total XP", value: fmtNumber(s?.totalXp || 0), sub: `${fmtNumber(lvl?.toNext ?? 0)} XP to level ${(lvl?.level || 1) + 1}`, iconName: "bolt" }),
    statCard({ label: "Current level", value: lvl?.level || 1, sub: lvl?.name || "Beginner", iconName: "award" }),
    statCard({ label: "Lectures done", value: s?.completedLectures || 0, sub: "Completed (90%+ watched)", iconName: "play-circle" }),
    statCard({ label: "Tests attempted", value: "…", sub: "Submitted attempts", iconName: "clipboard", id: "stat-tests" }),
    statCard({ label: "Average score", value: "…", sub: "Across submitted tests", iconName: "percent", id: "stat-average" }),
    statCard({ label: "Best performance", value: "…", sub: "Highest percentage", iconName: "trophy", id: "stat-best" }),
    statCard({ label: "Study streak", value: `${s?.streak || 0} ${s?.streak === 1 ? "day" : "days"}`, sub: streakHint(s?.streak || 0), iconName: "flame" })
  );
  wrap.appendChild(statsRow);

  const continuePanel = panel("Continue learning", "Pick up where you left off", "/lectures", "All lectures");
  const continueBody = h("div", { class: "continue-list" }, h("p", { class: "muted small" }, "Loading your progress…"));
  continuePanel.body.appendChild(continueBody);

  const batchesPanel = panel("My batches", "Programmes you can access", "/batches", "View all");
  const batchesBody = h("div", { class: "content-grid" }, skeletonCards(2));
  batchesPanel.body.appendChild(batchesBody);

  const testsPanel = panel("Tests", "Live now and upcoming", "/tests", "Test centre");
  const testsBody = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Loading tests…"));
  testsPanel.body.appendChild(testsBody);

  const resultsPanel = panel("Latest results", "Your most recent attempts", "/results", "All results");
  const resultsBody = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Loading results…"));
  resultsPanel.body.appendChild(resultsBody);

  const notesPanel = panel("Notifications", "Announcements and updates", "/notifications", "View all");
  const notesBody = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Loading…"));
  notesPanel.body.appendChild(notesBody);

  const recommendedPanel = panel("Recommended lectures", "Popular in your track", "/explore", "Explore");
  const recommendedBody = h("div", { class: "content-grid" }, skeletonCards(3));
  recommendedPanel.body.appendChild(recommendedBody);

  wrap.appendChild(h("div", { class: "dash-grid" },
    cell(continuePanel, "col-8"),
    cell(notesPanel, "col-4"),
    cell(testsPanel, "col-7"),
    cell(resultsPanel, "col-5"),
    cell(batchesPanel, "col-7"),
    cell(recommendedPanel, "col-5")
  ));

  wrap.appendChild(h("div", { class: "dash-grid" },
    cell(supportCard(), "col-12")
  ));

  // ---- data loading (parallel) ----
  let dashboardData = {};
  try {
    dashboardData = await api.get("/api/dashboard");
  } catch (error) {
    console.error("Dashboard data request failed:", error);
    dashboardData = {
      batches: { ok: false, error: error.message },
      lectures: { ok: false, error: error.message },
      tests: { ok: false, error: error.message },
      attempts: { ok: false, error: error.message },
      notifications: { ok: false, error: error.message },
      series: { ok: false, error: error.message }
    };
  }
  const sectionResult = key => {
    const section = dashboardData[key];
    return section?.ok
      ? { status: "fulfilled", value: section.data }
      : { status: "rejected", reason: new Error(section?.error || "This section could not be loaded.") };
  };
  const batchesRes = sectionResult("batches");
  const lecturesRes = sectionResult("lectures");
  const testsRes = sectionResult("tests");
  const attemptsRes = sectionResult("attempts");
  const notificationsRes = sectionResult("notifications");
  const seriesRes = sectionResult("series");

  const summary = attemptsRes.status === "fulfilled" ? attemptsRes.value?.summary : null;
  setStat(statsRow, "stat-tests", summary?.attempted ?? 0);
  setStat(statsRow, "stat-average", summary?.average === null || summary?.average === undefined ? "—" : `${summary.average}%`);
  setStat(statsRow, "stat-best", summary?.best === null || summary?.best === undefined ? "—" : `${summary.best}%`);

  renderContinue(continueBody, lecturesRes, batchesRes);
  renderBatches(batchesBody, batchesRes);
  renderTests(testsBody, testsRes);
  renderResults(resultsBody, attemptsRes);
  renderNotifications(notesBody, notificationsRes);
  renderRecommended(recommendedBody, lecturesRes, seriesRes);

  revealOnScroll(wrap);
  return wrap;
}

function setStat(container, id, value) {
  const el = container.querySelector(`#${id}`)?.closest(".stat-card")?.querySelector("strong");
  if (el) animateCounter(el, Number(value) || 0, { format: v => typeof value === "string" && value.includes("%") ? `${Math.round(v)}%` : fmtNumber(Math.round(v)) });
}

function cell(panel, span) {
  // Most panels are { el, body }; standalone cards are already DOM elements.
  // Accept both shapes so one optional dashboard card cannot crash the page.
  const element = panel?.el || panel;
  if (!element || !element.classList) {
    console.warn("Dashboard skipped an invalid panel:", panel);
    return h("div", { class: span });
  }
  element.classList.add(span);
  return element;
}

function welcomeBanner(p, s, lvl) {
  const xpPct = Math.round((lvl?.progress || 0) * 100);
  return h("section", { class: "hero-welcome", "aria-label": "Welcome" },
    h("div", { style: "min-width:0" },
      h("span", { class: "eyebrow", text: "Your preparation, your pace" }),
      h("h2", null, "Ready to make today count?"),
      h("p", { text: `${p?.dailyGoalMinutes ? `Daily target: ${fmtMinutes(p.dailyGoalMinutes)}.` : ""} ${s?.streak ? `You are on a ${s.streak}-day streak — protect it.` : "Start a streak today with one lecture."}` })
    ),
    h("div", { class: "hero-xp" },
      h("div", { class: "xp-orb", style: `--p:${xpPct}`, role: "img", "aria-label": `Level ${lvl?.level || 1}, ${xpPct}% to next level` },
        h("div", null, h("b", { text: String(lvl?.level || 1) }), h("small", { text: "LEVEL" }))
      ),
      h("div", { style: "min-width:180px" },
        h("div", { class: "row between gap-8 tiny muted" }, h("span", { text: lvl?.name || "Beginner" }), h("span", { text: `${fmtNumber(s?.totalXp || 0)} XP` })),
        h("div", { class: "progress mt-8" }, h("span", { style: `width:${xpPct}%` })),
        h("small", { class: "faint", text: `${fmtNumber(lvl?.toNext ?? 0)} XP to ${lvl?.nextLevelName || "next level"}` })
      )
    )
  );
}

function panel(title, subtitle, href, linkText) {
  const body = h("div", { class: "stack gap-12" });
  const el = card("",
    h("div", { class: "panel-title" },
      h("div", null, h("h3", { text: title }), h("p", { text: subtitle })),
      h("a", { class: "text-link", href }, linkText, icon("arrow-right"))
    ),
    body
  );
  return { el, body };
}

function renderContinue(container, lecturesRes, batchesRes) {
  clear(container);
  if (lecturesRes.status !== "fulfilled") {
    container.appendChild(emptyState({ title: "Could not load your progress", message: lecturesRes.reason?.message || "", error: true, iconName: "alert" }));
    return;
  }
  const items = lecturesRes.value?.items || [];
  if (!items.length) {
    container.appendChild(emptyState({
      title: "Nothing in progress yet",
      message: "Start any lecture and it will show up here with your resume point.",
      action: h("a", { class: "btn btn-soft btn-sm", href: "/lectures" }, "Browse lectures", icon("arrow-right"))
    }));
    return;
  }
  for (const lecture of items.slice(0, 4)) {
    const pct = lecture.durationSec ? Math.min(100, Math.round((lecture.progress?.watchedSeconds || 0) / lecture.durationSec * 100)) : 0;
    container.appendChild(h("a", { class: "lecture-row", href: `/lecture/${lecture.id}` },
      h("div", { class: "thumb" }, thumbnail(lecture.thumbnail || (lecture.youtubeId ? `https://i.ytimg.com/vi/${lecture.youtubeId}/mqdefault.jpg` : ""), { alt: "" })),
      h("div", { style: "min-width:0" },
        h("b", { class: "truncate", text: lecture.title }),
        h("small", { text: `${lecture.subject || "Lecture"}${lecture.chapter ? ` · ${lecture.chapter}` : ""} · resume at ${fmtDuration(lecture.progress?.positionSec || 0)}` }),
        h("div", { class: "progress-mini mt-8" }, h("span", { style: `width:${pct}%` }))
      ),
      h("span", { class: "row gap-8 nowrap" }, pct ? h("small", { class: "muted", text: `${pct}%` }) : null, icon("play-circle"))
    ));
  }
}

function renderBatches(container, res) {
  clear(container);
  if (res.status !== "fulfilled") { container.appendChild(emptyState({ title: "Could not load batches", message: res.reason?.message || "", error: true, iconName: "alert" })); return; }
  const items = (res.value?.items || []).slice(0, 3);
  if (!items.length) {
    container.appendChild(emptyState({
      title: "No batches available yet",
      message: "When your institute publishes a batch for your exam and class, it appears here automatically.",
      action: state.session?.profile?.onboarded ? h("a", { class: "btn btn-soft btn-sm", href: "/redeem" }, "Redeem an access code", icon("key")) : null
    }));
    return;
  }
  for (const batch of items) {
    container.appendChild(h("a", { class: "content-card", href: `/batches/${batch.id}` },
      h("div", { class: "thumb" }, thumbnail(batch.thumbnail, { alt: batch.name, fallbackIcon: "layers" }),
        h("span", { class: "badge badge-violet" }, batch.accessType === "free" || batch.accessType === "public" ? "Free" : batch.enrolled ? "Enrolled" : "Members")),
      h("div", { class: "body" },
        h("h3", { class: "clamp-2", text: batch.name }),
        h("div", { class: "meta" }, icon("user"), batch.teacher || "Faculty", batch.targetYear ? h("span", null, `· ${batch.targetYear}`) : null)
      )
    ));
  }
}

function renderTests(container, res) {
  clear(container);
  if (res.status !== "fulfilled") { container.appendChild(emptyState({ title: "Could not load tests", message: res.reason?.message || "", error: true, iconName: "alert" })); return; }
  const items = res.value?.items || [];
  const live = items.filter(t => t.status === "live");
  const upcoming = items.filter(t => t.status === "upcoming");
  if (!live.length && !upcoming.length) {
    container.appendChild(emptyState({ title: "No tests scheduled", message: "Live and upcoming tests will appear here the moment they are published.", iconName: "clipboard" }));
    return;
  }
  for (const test of [...live, ...upcoming].slice(0, 4)) {
    const isLive = test.status === "live";
    container.appendChild(h("a", { class: "notification-item", href: `/tests/${test.id}` },
      h("span", { class: "n-icon" }, icon("clipboard")),
      h("div", { class: "grow" },
        h("b", { text: test.title }),
        h("p", { text: `${test.subject || "All subjects"} · ${test.durationMin ? `${test.durationMin} min` : "No time limit"}${test.maxMarks ? ` · ${test.maxMarks} marks` : ""}` }),
        h("time", { text: isLive ? `Ends ${fmtDateTime(test.endAt)}` : `Starts ${fmtDateTime(test.startAt)}` })
      ),
      h("span", { class: `badge ${isLive ? "badge-live badge-mint" : "badge-amber"}` }, isLive ? "● LIVE" : "UPCOMING")
    ));
  }
}

function renderResults(container, res) {
  clear(container);
  if (res.status !== "fulfilled") { container.appendChild(emptyState({ title: "Could not load results", message: res.reason?.message || "", error: true, iconName: "alert" })); return; }
  const items = (res.value?.items || []).filter(i => i.submittedAt).slice(0, 4);
  if (!items.length) {
    container.appendChild(emptyState({ title: "No results yet", message: "Submit a test and your server-graded result appears here.", iconName: "trophy" }));
    return;
  }
  for (const attempt of items) {
    container.appendChild(h("a", { class: "notification-item", href: `/results/${attempt.id}` },
      h("span", { class: "n-icon" }, icon("trophy")),
      h("div", { class: "grow" },
        h("b", { text: attempt.testTitle || "Test" }),
        h("p", { text: `${fmtDateTime(attempt.submittedAt)} · ${attempt.correct}/${attempt.correct + attempt.incorrect + attempt.unattempted} correct${attempt.released ? "" : " · result pending"}` })
      ),
      h("div", { style: "text-align:right" },
        h("b", { style: "font-family:var(--font-display);font-size:1.05rem" }, `${attempt.score}/${attempt.maxMarks}`),
        h("small", { class: "muted", text: attempt.released ? `${attempt.percentage}%` : "—" })
      )
    ));
  }
}

function renderNotifications(container, res) {
  clear(container);
  if (res.status !== "fulfilled") { container.appendChild(emptyState({ title: "Could not load notifications", message: res.reason?.message || "", error: true, iconName: "alert" })); return; }
  const items = (res.value?.items || []).slice(0, 4);
  if (!items.length) {
    container.appendChild(emptyState({ title: "No notifications", message: "Announcements from your institute will show up here.", iconName: "bell" }));
    return;
  }
  for (const note of items) {
    container.appendChild(h("a", { class: `notification-item ${note.read ? "" : "unread"}`, href: note.link || "/notifications" },
      h("span", { class: "n-icon" }, icon("bell")),
      h("div", { class: "grow" },
        h("b", { text: note.title }),
        note.message ? h("p", { class: "clamp-2", text: note.message }) : null,
        h("time", { text: fmtRelative(note.createdAt) })
      )
    ));
  }
}

function renderRecommended(container, lecturesRes, seriesRes) {
  clear(container);
  const items = lecturesRes.status === "fulfilled" ? (lecturesRes.value?.items || []) : [];
  if (!items.length) {
    container.appendChild(emptyState({ title: "No recommendations yet", message: "Watch a couple of lectures and we will highlight more from the same series.", iconName: "sparkle" }));
    return;
  }
  for (const lecture of items.slice(0, 3)) {
    container.appendChild(h("a", { class: "content-card", href: `/lecture/${lecture.id}` },
      h("div", { class: "thumb" }, thumbnail(lecture.thumbnail || (lecture.youtubeId ? `https://i.ytimg.com/vi/${lecture.youtubeId}/mqdefault.jpg` : ""), { alt: lecture.title })),
      h("div", { class: "body" },
        h("h3", { class: "clamp-2", text: lecture.title }),
        h("div", { class: "meta" }, icon("clock"), lecture.durationSec ? fmtDuration(lecture.durationSec) : "Lecture")
      )
    ));
  }
}

function supportCard() {
  return card("card-accent",
    h("div", { class: "row between gap-16", style: "flex-wrap:wrap" },
      h("div", { style: "min-width:240px" },
        h("h3", { text: "Feedback and support" }),
        h("p", { class: "muted small", text: "Video not playing, a wrong answer, or an idea for a new feature? Tell us — every report is tracked and answered." })
      ),
      h("div", { class: "row gap-8", style: "flex-wrap:wrap" },
        h("a", { class: "btn btn-soft", href: "/feedback" }, icon("message"), "Send feedback"),
        h("a", { class: "btn btn-ghost", href: "/settings" }, icon("settings"), "Settings")
      )
    )
  );
}

function streakHint(streak) {
  if (!streak) return "Watch one lecture today to start";
  if (streak >= 30) return "Unstoppable — keep going";
  if (streak >= 7) return "One strong week";
  return "Watch daily to keep it alive";
}

export { countdown, initials, badge, avatar, progressBar, alertBox, sectionHead, fmtNumber };
