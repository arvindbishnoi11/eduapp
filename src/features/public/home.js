/** Public marketing homepage — data-driven from /api/public/settings. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { pageHead, emptyState, thumbnail } from "../../core/format-extra.js";
import { fmtDuration } from "../../core/format.js";

const TRACKS = [
  { id: "JEE", number: "01 / ENGINEERING", symbol: "∑", title: "JEE", desc: "Build concepts. Crack the challenge.", tone: "jee" },
  { id: "NEET", number: "02 / MEDICAL", symbol: "＋", title: "NEET", desc: "Master the science of success.", tone: "neet" },
  { id: "Class 11", number: "03 / SCHOOL", symbol: "11", title: "Class 11", desc: "Get your fundamentals right.", tone: "class-eleven" },
  { id: "Class 12", number: "04 / SCHOOL", symbol: "12", title: "Class 12", desc: "Turn preparation into performance.", tone: "class-twelve" }
];

export async function renderHome() {
  let data = null;
  let failure = null;
  try {
    const response = await fetch("/api/public/settings", { headers: { accept: "application/json" } });
    data = await response.json();
    if (!response.ok) failure = data?.error || "Could not load homepage content.";
  } catch (error) {
    failure = error.message;
  }

  // Initialise flags before using them to render the hero. Reading a const
  // declared later in this function triggers a temporal-dead-zone ReferenceError.
  const flags = data?.featureFlags || {};
  const homepage = data?.homepage;
  const el = h("div", null);
  el.appendChild(hero(flags.banners === false ? [] : (data?.banners || [])));
  el.appendChild(tracks());

  // A section is hidden when the Super Admin switched it off on the Homepage tab
  // or when the related feature flag is off (banners / enrolment).
  const FLAG_FOR_SECTION = { banners: "banners", featured_batches: "enrollment" };
  const visible = id => {
    const flag = FLAG_FOR_SECTION[id];
    if (flag && flags[flag] === false) return false;
    return !homepage?.sections?.length || homepage.sections.find(s => s.id === id)?.visible !== false;
  };

  if (data?.batches?.length && visible("featured_batches")) el.appendChild(section("Featured batches", "Structured programmes with lectures, tests and resources.", data.batches.map(batchCard)));
  if (data?.series?.length && visible("featured_series")) el.appendChild(section("Lecture series", "Chapter-wise playlists with progress tracking.", data.series.map(seriesCard)));
  if (data?.lectures?.length && visible("popular_lectures")) el.appendChild(section("Popular lectures", "Start watching in one click.", data.lectures.slice(0, 4).map(lectureCard)));
  if (data?.announcements && visible("announcements")) el.appendChild(announcements(data.announcements));
  if (failure) el.appendChild(h("div", { class: "alert alert-warn", style: "margin:24px 0" }, icon("alert"), h("div", null, h("b", { text: "Some homepage content could not be loaded" }), h("div", { text: failure }))));
  if (!data?.configured) el.appendChild(h("div", { class: "alert alert-info", style: "margin:24px 0" }, icon("info"), h("div", { text: data?.message || "Content storage is not configured yet." })));

  el.appendChild(cta());
  return el;
}

function hero(banners) {
  const banner = banners[0];
  return h("section", { class: "hero" },
    h("div", { class: "hero-copy" },
      h("span", { class: "eyebrow", text: "Your next chapter starts here" }),
      h("h1", null, "Learn smarter.", h("br"), h("span", { class: "gradient-text" }, "Score bigger.")),
      h("p", { class: "hero-sub", text: "One focused space for school syllabus and competitive exam preparation. Structured batches, lecture series, server-graded tests and a progress system that reflects real work." }),
      h("div", { class: "hero-actions" },
        h("a", { class: "btn btn-primary btn-lg", href: "/signup" }, "Get started", icon("arrow-right")),
        h("a", { class: "btn btn-ghost", href: "#tracks" }, "Explore tracks", icon("chevron-down"))
      ),
      banner ? h("div", { class: "mt-24" },
        h("a", { class: "banner-card", href: banner.destination || "/signup" },
          h("div", null,
            h("span", { class: "badge badge-violet mb-8" }, banner.ctaText || "New"),
            h("b", { style: "display:block;font-size:.95rem" }, banner.title),
            banner.subtitle ? h("small", { class: "muted", text: banner.subtitle }) : null
          ),
          h("span", { class: "banner-cta" }, icon("arrow-right"))
        )
      ) : null,
      h("div", { class: "trust-row" },
        h("div", { class: "avatar-stack" }, h("i", { text: "J" }), h("i", { text: "N" }), h("i", { text: "11" }), h("i", { text: "12" })),
        h("span", { text: "Built for ambitious learners" })
      )
    ),
    h("div", { class: "hero-art", "aria-hidden": "true" },
      h("div", { class: "orbit orbit-one" }),
      h("div", { class: "orbit orbit-two" }),
      h("div", { class: "float-card card-top" }, h("span", { class: "mini-icon purple" }, "✦"), h("div", null, h("b", { text: "Stay consistent" }), h("small", { text: "XP for every minute you study" }))),
      h("div", { class: "study-panel" },
        h("div", { class: "panel-head" }, h("span", { class: "panel-label", text: "Your study space" }), h("span", { class: "live-pill", text: "READY" })),
        h("div", { class: "study-symbol" }, "E", h("span", { text: "G" })),
        h("div", { class: "panel-title" }, "Make every study session count."),
        h("div", { class: "progress" }, h("span", { style: "width:64%" })),
        h("div", { class: "panel-foot" }, h("span", { text: "YOUR GOALS" }), h("b", { text: "START TODAY ↗" }))
      ),
      h("div", { class: "float-card card-bottom" }, h("span", { class: "mini-icon orange" }, "⚡"), h("div", null, h("b", { text: "Practice mode" }), h("small", { text: "Server-graded tests" }))),
      h("div", { class: "spark spark-a" }, "✳"),
      h("div", { class: "spark spark-b" }, "✦")
    )
  );
}

function tracks() {
  return h("section", { class: "section-block", id: "tracks" },
    h("div", { class: "section-heading" },
      h("div", null,
        h("span", { class: "eyebrow", text: "Choose your path" }),
        h("h2", null, "What are you preparing for?")
      ),
      h("p", { text: "Pick your track and make progress one lesson at a time." })
    ),
    h("div", { class: "course-grid" },
      ...TRACKS.map(track => h("a", { class: `course-card ${track.tone}`, href: `/signup?exam=${encodeURIComponent(track.id === "Class 11" || track.id === "Class 12" ? "" : track.id)}` },
        h("span", { class: "course-number", text: track.number }),
        h("span", { class: "course-icon", text: track.symbol }),
        h("strong", { text: track.title }),
        h("span", { class: "course-desc", text: track.desc }),
        h("span", { class: "course-arrow" }, icon("arrow-right"))
      ))
    )
  );
}

function section(title, subtitle, items) {
  const list = Array.isArray(items) ? items : [items];
  if (!list.filter(Boolean).length) return h("div");
  return h("section", { class: "section-block" },
    h("div", { class: "section-heading" },
      h("div", null, h("h2", { text: title }), h("p", { text: subtitle }))
    ),
    h("div", { class: "content-grid" }, ...list)
  );
}

function batchCard(batch) {
  return h("a", { class: "content-card", href: "/signup" },
    h("div", { class: "thumb" }, thumbnail(batch.thumbnail, { alt: batch.name, fallbackIcon: "layers" })),
    h("div", { class: "body" },
      h("h3", { class: "clamp-2", text: batch.name }),
      h("div", { class: "meta" }, icon("user"), batch.teacher || "EasyGame faculty")
    ),
    h("div", { class: "foot" },
      h("span", { class: "badge", text: batch.exam || "All tracks" }),
      h("span", { class: "text-link tiny" }, "Join free ", icon("arrow-right"))
    )
  );
}

function seriesCard(series) {
  return h("a", { class: "content-card", href: "/signup" },
    h("div", { class: "thumb" }, thumbnail(series.thumbnail, { alt: series.title, fallbackIcon: "book" })),
    h("div", { class: "body" },
      h("h3", { class: "clamp-2", text: series.title }),
      h("p", { class: "muted small clamp-2", text: series.description || `${series.subject || "General"}${series.chapter ? ` · ${series.chapter}` : ""}` })
    ),
    h("div", { class: "foot" },
      series.subject ? h("span", { class: "badge badge-cyan", text: series.subject }) : null,
      h("span", { class: "text-link tiny" }, "Preview ", icon("arrow-right"))
    )
  );
}

function lectureCard(lecture) {
  return h("a", { class: "content-card", href: "/signup" },
    h("div", { class: "thumb" }, thumbnail(lecture.thumbnail || (lecture.youtubeId ? `https://i.ytimg.com/vi/${lecture.youtubeId}/mqdefault.jpg` : ""), { alt: lecture.title })),
    h("div", { class: "body" },
      h("h3", { class: "clamp-2", text: lecture.title }),
      h("div", { class: "meta" }, icon("clock"), lecture.durationSec ? fmtDuration(lecture.durationSec) : "Lecture")
    )
  );
}

function announcements(text) {
  return h("section", { class: "section-block" },
    h("div", { class: "card card-accent" },
      h("div", { class: "row gap-12 mb-8" }, icon("bell"), h("h3", { text: "Announcements" })),
      h("p", { class: "muted", style: "white-space:pre-line", text: text })
    )
  );
}

function cta() {
  return h("section", { class: "bottom-cta" },
    h("div", null,
      h("span", { class: "eyebrow", text: "Ready when you are" }),
      h("h2", null, "Your goals deserve a game plan.")
    ),
    h("a", { class: "btn btn-primary btn-lg", href: "/signup" }, "Create free account", icon("arrow-right"))
  );
}

export { pageHead, emptyState, clear };
