/** Batches, batch detail, lecture series, lecture library and explore pages. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { profile, state } from "../../core/store.js";
import {
  pageHead, emptyState, card, badge, thumbnail, progressBar, sectionHead, skeletonCards, alertBox, tabs
} from "../../core/format-extra.js";
import { fmtDuration, fmtDate, fmtDateTime, statusTone } from "../../core/format.js";

function filterBar({ placeholder = "Search…", filters = [], onSearch, onFilter, searchValue = "" }) {
  const search = h("input", { class: "input", type: "search", placeholder, value: searchValue, "aria-label": placeholder });
  let timer;
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => onSearch?.(search.value.trim().toLowerCase()), 240);
  });
  const bar = h("div", { class: "toolbar" },
    h("div", { class: "search" }, icon("search"), search)
  );
  filters.forEach(filter => {
    const select = h("select", { class: "select filter-select", "aria-label": filter.label },
      h("option", { value: "", text: filter.label }),
      ...filter.options.map(option => h("option", { value: option.value ?? option, text: option.label ?? option }))
    );
    select.addEventListener("change", () => onFilter?.(filter.key, select.value));
    bar.appendChild(select);
  });
  return bar;
}

/* ------------------------------------------------------------------ batches */
export async function renderBatches() {
  const wrap = h("div", { class: "stack gap-16" });
  const p = profile();
  wrap.appendChild(pageHead({
    eyebrow: "Your programmes",
    title: "My Batches",
    subtitle: `Batches published for ${p?.exam || "your exam"} · ${p?.level || "your class"}. Secret batches unlock with an access code.`,
    actions: h("a", { class: "btn btn-soft", href: "/redeem" }, icon("key"), "Redeem code")
  }));
  const body = h("div", { class: "content-grid" }, skeletonCards(4));
  wrap.appendChild(body);

  let all = [];
  let filter = "";
  const draw = () => {
    clear(body);
    const items = all.filter(b => !filter || b.accessType === filter);
    if (!items.length) {
      body.appendChild(emptyState({
        title: filter ? "No batches of this type" : "No batches yet",
        message: filter ? "Try a different filter." : "When your institute publishes a batch you can access, it appears here. If you were given a code, redeem it to unlock a secret batch.",
        action: h("a", { class: "btn btn-soft btn-sm", href: "/redeem" }, icon("key"), "Redeem an access code")
      }));
      return;
    }
    items.forEach(batch => body.appendChild(batchCard(batch)));
  };

  try {
    const data = await api.get("/api/content/batches");
    all = data.items || [];
    wrap.insertBefore(filterBar({
      placeholder: "Search batches…",
      filters: [{ key: "accessType", label: "All access types", options: [
        { value: "public", label: "Public" }, { value: "free", label: "Free" }, { value: "secret", label: "Secret code" },
        { value: "invite", label: "Invite only" }, { value: "premium", label: "Premium" }, { value: "private", label: "Private" }
      ]}],
      onSearch: term => { all = (all._source || all); applySearch(term); },
      onFilter: (key, value) => { filter = value; draw(); }
    }), body);
    wrap._source = all;
    draw();
  } catch (error) {
    clear(body);
    body.appendChild(emptyState({ title: "Could not load batches", message: error.message, error: true, iconName: "alert" }));
  }

  function applySearch(term) {
    const source = wrap._source || all;
    all = term ? source.filter(b => [b.name, b.teacher, b.description, b.subject].join(" ").toLowerCase().includes(term)) : source;
    draw();
  }

  return wrap;
}

function batchCard(batch) {
  const tone = batch.accessType === "free" || batch.accessType === "public" ? "badge-mint" : batch.enrolled ? "badge-cyan" : "badge-amber";
  const label = batch.accessType === "free" || batch.accessType === "public" ? "Free access" : batch.enrolled ? "Enrolled" : "Code required";
  return h("a", { class: "content-card", href: `/batches/${batch.id}` },
    h("div", { class: "thumb" }, thumbnail(batch.thumbnail, { alt: batch.name, fallbackIcon: "layers" }), h("span", { class: `badge ${tone}` }, label)),
    h("div", { class: "body" },
      h("h3", { class: "clamp-2", text: batch.name }),
      batch.description ? h("p", { class: "muted small clamp-2", text: batch.description }) : null,
      h("div", { class: "meta" }, icon("user"), batch.teacher || "Faculty", batch.targetYear ? h("span", null, `· ${batch.targetYear}`) : null)
    ),
    h("div", { class: "foot" },
      h("span", { class: "tiny faint", text: batch.startDate ? `Starts ${fmtDate(batch.startDate)}` : "Schedule TBA" }),
      h("span", { class: "text-link tiny" }, "Open", icon("arrow-right"))
    )
  );
}

/* -------------------------------------------------------------- batch page */
export async function renderBatch({ params }) {
  const wrap = h("div", { class: "stack gap-16" });
  let batch, series = [], lectures = [], tests = [];
  try {
    const [batchRes, seriesRes, lecturesRes, testsRes] = await Promise.all([
      api.get(`/api/content/batches/${params.id}`),
      api.get("/api/content/series", { batchId: params.id }),
      api.get("/api/content/lectures", { batchId: params.id, limit: 100 }),
      api.get("/api/content/tests")
    ]);
    batch = batchRes.item;
    series = seriesRes.items || [];
    lectures = lecturesRes.items || [];
    tests = (testsRes.items || []).filter(t => t.batchId === params.id);
  } catch (error) {
    wrap.appendChild(emptyState({
      title: error.status === 404 ? "This batch is not available" : "Could not load this batch",
      message: error.status === 404
        ? "It may be unpublished, or it may need an access code. Secret batches only open after you redeem a code."
        : error.message,
      error: true, iconName: "lock",
      action: h("div", { class: "row gap-8", style: "justify-content:center" },
        h("a", { class: "btn btn-soft btn-sm", href: "/redeem" }, icon("key"), "Redeem a code"),
        h("a", { class: "btn btn-ghost btn-sm", href: "/batches" }, "All batches"))
    }));
    return wrap;
  }

  wrap.appendChild(h("div", null,
    h("a", { class: "text-link tiny", href: "/batches" }, icon("arrow-left"), "All batches")
  ));
  wrap.appendChild(h("section", { class: "hero-welcome" },
    h("div", { style: "flex:1 1 320px" },
      h("span", { class: "eyebrow", text: `${batch.exam || "All tracks"}${batch.classLevel ? ` · ${batch.classLevel}` : ""}${batch.targetYear ? ` · ${batch.targetYear}` : ""}` }),
      h("h2", { text: batch.name }),
      batch.description ? h("p", { class: "mt-8", text: batch.description }) : null,
      h("div", { class: "row gap-12 mt-16", style: "flex-wrap:wrap" },
        h("span", { class: "row gap-8 small muted" }, icon("user"), batch.teacher || "Faculty"),
        batch.startDate ? h("span", { class: "row gap-8 small muted" }, icon("calendar"), `${fmtDate(batch.startDate)}${batch.endDate ? ` → ${fmtDate(batch.endDate)}` : ""}`) : null,
        h("span", { class: `badge ${batch.accessType === "free" || batch.accessType === "public" ? "badge-mint" : batch.enrolled ? "badge-cyan" : "badge-amber"}` },
          batch.accessType === "free" || batch.accessType === "public" ? "Free batch" : batch.enrolled ? "You are enrolled" : "Code required")
      )
    ),
    batch.thumbnail ? h("img", { src: batch.thumbnail, alt: "", style: "width:min(300px,100%);border-radius:var(--r-lg);aspect-ratio:16/9;object-fit:cover" }) : null
  ));

  if (batch.announcement) {
    wrap.appendChild(alertBox(batch.announcement, { tone: "info", title: "Announcement" }));
  }

  if (tests.length) {
    wrap.appendChild(h("section", { class: "section" },
      sectionHead({ title: "Tests in this batch", subtitle: "Server-graded attempts with released results." }),
      ...tests.map(test => h("a", { class: "notification-item", href: `/tests/${test.id}` },
        h("span", { class: "n-icon" }, icon("clipboard")),
        h("div", { class: "grow" }, h("b", { text: test.title }), h("p", { text: `${test.subject || "All subjects"} · ${test.durationMin || "—"} min · ${test.maxMarks || "—"} marks` })),
        badge(test.status === "live" ? "● LIVE" : test.status === "upcoming" ? "UPCOMING" : test.status === "result" ? "RESULT OUT" : test.status.toUpperCase(), statusTone(test.status), { dot: test.status === "live" })
      ))
    ));
  }

  const seriesWithLectures = series.length
    ? series
    : lectures.length
      ? [{ id: "", title: "Lectures", subject: "", description: "", sortOrder: 0 }]
      : [];

  wrap.appendChild(h("section", { class: "section" },
    sectionHead({ title: "Lecture series", subtitle: series.length ? `${series.length} series in this batch` : "" }),
    seriesWithLectures.length
      ? h("div", { class: "content-grid" }, ...seriesWithLectures.map(s => h("a", { class: "content-card", href: s.id ? `/series/${s.id}` : "#lectures" },
        h("div", { class: "body", style: "padding-top:16px" },
          h("div", { class: "row between gap-8" }, h("h3", { class: "clamp-2", text: s.title || "Lectures" }), s.subject ? badge(s.subject, "badge-cyan") : null),
          s.description ? h("p", { class: "muted small clamp-2", text: s.description }) : null,
          h("div", { class: "meta" }, icon("play-circle"), `${lectures.filter(l => !s.id || l.seriesId === s.id).length} lectures`)
        )
      )))
      : emptyState({ title: "No lectures yet", message: "This batch has been created but no lectures have been published.", iconName: "play-circle" })
  ));

  if (lectures.length) {
    wrap.appendChild(h("section", { class: "section", id: "lectures" },
      sectionHead({ title: "All lectures", subtitle: `${lectures.length} lectures · progress is saved automatically` }),
      ...lectures.map(lectureRow)
    ));
  }

  return wrap;
}

export function lectureRow(lecture, { active = false } = {}) {
  const pct = lecture.durationSec ? Math.min(100, Math.round(((lecture.progress?.watchedSeconds) || 0) / lecture.durationSec * 100)) : 0;
  return h("a", { class: `lecture-row ${active ? "active" : ""}`.trim(), href: `/lecture/${lecture.id}` },
    h("div", { class: "thumb" }, thumbnail(lecture.thumbnail || (lecture.youtubeId ? `https://i.ytimg.com/vi/${lecture.youtubeId}/mqdefault.jpg` : ""), { alt: "" }),
      lecture.progress?.completed ? h("span", { class: "badge badge-mint", style: "position:absolute;bottom:4px;left:4px" }, "✓") : null),
    h("div", { style: "min-width:0" },
      h("b", { class: "truncate", text: lecture.title }),
      h("small", { class: "truncate", text: `${lecture.subject || "Lecture"}${lecture.chapter ? ` · ${lecture.chapter}` : ""}${lecture.teacher ? ` · ${lecture.teacher}` : ""}` }),
      pct ? h("div", { class: "progress-mini mt-8" }, h("span", { style: `width:${pct}%` })) : null
    ),
    h("span", { class: "dur" }, lecture.durationSec ? fmtDuration(lecture.durationSec) : "—")
  );
}

/* ------------------------------------------------------------- series page */
export async function renderSeries({ params }) {
  const wrap = h("div", { class: "stack gap-16" });
  let series, lectures = [];
  try {
    const [seriesRes, lecturesRes] = await Promise.all([
      api.get(`/api/content/series/${params.id}`),
      api.get("/api/content/lectures", { seriesId: params.id, limit: 200 })
    ]);
    series = seriesRes.item;
    lectures = lecturesRes.items || [];
  } catch (error) {
    wrap.appendChild(emptyState({ title: "Series not available", message: error.message, error: true, iconName: "book" }));
    return wrap;
  }

  wrap.appendChild(h("a", { class: "text-link tiny", href: series.batchId ? `/batches/${series.batchId}` : "/lectures" }, icon("arrow-left"), "Back"));
  wrap.appendChild(h("section", { class: "hero-welcome" },
    h("div", { style: "flex:1 1 320px" },
      h("span", { class: "eyebrow", text: [series.subject, series.chapter].filter(Boolean).join(" · ") || "Lecture series" }),
      h("h2", { text: series.title }),
      series.description ? h("p", { class: "mt-8", text: series.description }) : null,
      h("div", { class: "row gap-12 mt-16", style: "flex-wrap:wrap" },
        series.teacher ? h("span", { class: "row gap-8 small muted" }, icon("user"), series.teacher) : null,
        series.exam ? badge(series.exam, "badge-violet") : null,
        series.classLevel ? badge(series.classLevel, "badge-cyan") : null,
        h("span", { class: "small muted" }, `${lectures.length} lectures`)
      )
    ),
    series.thumbnail ? h("img", { src: series.thumbnail, alt: "", style: "width:min(300px,100%);border-radius:var(--r-lg);aspect-ratio:16/9;object-fit:cover" }) : null
  ));

  wrap.appendChild(h("section", { class: "section" },
    sectionHead({ title: "Lectures", subtitle: "Progress and resume points sync across your devices." }),
    lectures.length
      ? h("div", null, ...lectures.map(lecture => lectureRow(lecture)))
      : emptyState({ title: "No lectures in this series yet", message: "Lectures appear here as soon as they are published.", iconName: "play-circle" })
  ));

  return wrap;
}

/* ------------------------------------------------------------ lectures hub */
export async function renderLectures() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({ eyebrow: "Learn at your pace", title: "Lectures", subtitle: "Every published lecture you can access, with your resume point." }));
  const body = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Loading lectures…"));
  wrap.appendChild(body);

  try {
    const [lecturesRes, seriesRes] = await Promise.all([
      api.get("/api/content/lectures", { limit: 200 }),
      api.get("/api/content/series")
    ]);
    const lectures = lecturesRes.items || [];
    const seriesList = seriesRes.items || [];
    clear(body);
    if (!lectures.length) {
      body.appendChild(emptyState({ title: "No lectures yet", message: "Published lectures will appear here.", iconName: "play-circle" }));
      return wrap;
    }
    const groups = new Map();
    for (const lecture of lectures) {
      const key = lecture.seriesId || "__none";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(lecture);
    }
    const ordered = seriesList.filter(s => groups.has(s.id));
    for (const series of ordered) {
      body.appendChild(h("section", { class: "section" },
        sectionHead({ title: series.title, subtitle: [series.subject, series.chapter].filter(Boolean).join(" · ") || "", action: h("a", { class: "text-link tiny", href: `/series/${series.id}` }, "Open series", icon("arrow-right")) }),
        ...groups.get(series.id).map(l => lectureRow(l))
      ));
    }
    if (groups.has("__none")) {
      body.appendChild(h("section", { class: "section" },
        sectionHead({ title: "Standalone lectures", subtitle: "Not part of a series" }),
        ...groups.get("__none").map(l => lectureRow(l))
      ));
    }
  } catch (error) {
    clear(body);
    body.appendChild(emptyState({ title: "Could not load lectures", message: error.message, error: true, iconName: "alert" }));
  }
  return wrap;
}

/* ----------------------------------------------------------------- explore */
export async function renderExplore() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({ eyebrow: "Discover", title: "Explore", subtitle: "Everything available for your exam and class — batches, series and lectures." }));

  const [tabBatches, tabSeries, tabLectures] = [h("div", { class: "content-grid" }), h("div", { class: "content-grid" }), h("div", { class: "stack gap-8" })];
  const panels = { batches: tabBatches, series: tabSeries, lectures: tabLectures };
  const tabEl = tabs([
    { id: "batches", label: "Batches" }, { id: "series", label: "Lecture series" }, { id: "lectures", label: "Lectures" }
  ], {
    onChange: item => {
      Object.entries(panels).forEach(([key, el]) => el.classList.toggle("hidden", key !== item.id));
    }
  });
  wrap.appendChild(tabEl);
  tabSeries.classList.add("hidden");
  tabLectures.classList.add("hidden");
  wrap.append(tabBatches, tabSeries, tabLectures);

  const [batchesRes, seriesRes, lecturesRes] = await Promise.allSettled([
    api.get("/api/content/batches"),
    api.get("/api/content/series"),
    api.get("/api/content/lectures", { limit: 100 })
  ]);

  fill(tabBatches, batchesRes, batchCard, "No batches available yet");
  fill(tabSeries, seriesRes, series => h("a", { class: "content-card", href: `/series/${series.id}` },
    h("div", { class: "thumb" }, thumbnail(series.thumbnail, { alt: series.title, fallbackIcon: "book" })),
    h("div", { class: "body" },
      h("h3", { class: "clamp-2", text: series.title }),
      h("div", { class: "meta" }, icon("book"), [series.subject, series.chapter].filter(Boolean).join(" · ") || "Series")
    )
  ), "No series available yet");
  fill(tabLectures, lecturesRes, lecture => lectureRow(lecture), "No lectures available yet");

  return wrap;
}

function fill(container, result, render, emptyTitle) {
  clear(container);
  if (result.status !== "fulfilled") {
    container.appendChild(emptyState({ title: "Could not load", message: result.reason?.message || "", error: true, iconName: "alert" }));
    return;
  }
  const items = result.value?.items || [];
  if (!items.length) { container.appendChild(emptyState({ title: emptyTitle, message: "Content appears here as soon as it is published.", iconName: "compass" })); return; }
  items.slice(0, 24).forEach(item => container.appendChild(render(item)));
}

export { state, fmtDateTime, card, alertBox, skeletonCards, progressBar };
