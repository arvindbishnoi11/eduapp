/** Leaderboards and achievements. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { state, stats } from "../../core/store.js";
import { pageHead, emptyState, card, badge, avatar, tabs, alertBox } from "../../core/format-extra.js";
import { fmtNumber } from "../../core/format.js";

const SCOPES = [
  { id: "weekly", label: "This week" },
  { id: "monthly", label: "This month" },
  { id: "overall", label: "All time" },
  { id: "jee", label: "JEE", exam: "JEE" },
  { id: "neet", label: "NEET", exam: "NEET" }
];

export async function renderLeaderboard() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Compete honestly",
    title: "Leaderboard",
    subtitle: "Ranked by XP earned through verified lecture watching. Only your display name, level and XP are shown to other students."
  }));

  let scope = "weekly";
  const body = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Loading leaderboard…"));
  const tabBar = tabs(SCOPES.map(s => ({ id: s.id, label: s.label })), { onChange: item => { scope = item.id; load(); } });
  wrap.append(tabBar, body);

  let myBatches = [];
  try {
    myBatches = (await api.get("/api/content/batches")).items || [];
  } catch { /* optional */ }

  if (myBatches.length) {
    const select = h("select", { class: "select filter-select", "aria-label": "Batch leaderboard" },
      h("option", { value: "", text: "Batch leaderboard…" }),
      ...myBatches.map(b => h("option", { value: b.id, text: b.name }))
    );
    select.addEventListener("change", () => { if (select.value) { scope = `batch:${select.value}`; load(); } });
    tabBar.after(select);
  }

  async function load() {
    clear(body);
    body.appendChild(h("p", { class: "muted small" }, "Loading…"));
    try {
      const query = scope.startsWith("batch:")
        ? { scope: "batch", batchId: scope.split(":")[1] }
        : scope === "jee" || scope === "neet" ? { scope: "overall", exam: scope.toUpperCase() } : { scope };
      const data = await api.get("/api/leaderboard", query);
      clear(body);
      if (data.note) body.appendChild(alertBox(data.note, { tone: "info" }));
      if (data.me) {
        body.appendChild(h("div", { class: "leader-row me" },
          h("div", { class: "leader-rank", text: `#${data.me.rank}` }),
          h("div", { class: "row gap-12" }, avatar(data.me.name, { size: 36, soft: true }),
            h("div", null, h("b", { text: `${data.me.name} (you)` }), h("small", { class: "muted", text: `Level ${data.me.level}` }))),
          h("div", { style: "text-align:right" }, h("b", { text: `${fmtNumber(data.me.xp)} XP` }), h("small", { class: "muted", text: `${data.me.streak || 0}-day streak` }))
        ));
      }
      const items = data.items || [];
      if (!items.length) {
        body.appendChild(emptyState({ title: "No one on the board yet", message: "Be the first to earn XP this period.", iconName: "award" }));
        return;
      }
      for (const entry of items) {
        body.appendChild(h("div", { class: `leader-row ${entry.uid === state.user?.uid ? "me" : ""}` },
          h("div", { class: `leader-rank ${entry.rank === 1 ? "gold" : entry.rank === 2 ? "silver" : entry.rank === 3 ? "bronze" : ""}`, text: `#${entry.rank}` }),
          h("div", { class: "row gap-12", style: "min-width:0" },
            avatar(entry.name, { size: 36, soft: true }),
            h("div", { style: "min-width:0" },
              h("b", { class: "truncate", text: entry.name }),
              h("small", { class: "muted", text: `Level ${entry.level}${entry.exam ? ` · ${entry.exam}` : ""}` })
            )
          ),
          h("div", { style: "text-align:right" },
            h("b", { text: `${fmtNumber(entry.xp)} XP` }),
            h("div", null, h("small", { class: "muted", text: `${entry.streak || 0}-day streak` }))
          )
        ));
      }
    } catch (error) {
      clear(body);
      body.appendChild(emptyState({ title: "Could not load the leaderboard", message: error.message, error: true, iconName: "alert" }));
    }
  }

  await load();
  return wrap;
}

export function renderAchievements() {
  const wrap = h("div", { class: "stack gap-16" });
  const s = stats();
  const rules = state.session?.achievements || [];
  const earned = new Set(s?.achievements || []);

  wrap.appendChild(pageHead({
    eyebrow: "Milestones",
    title: "Achievements",
    subtitle: `${earned.size} of ${rules.length} unlocked. Achievements are awarded automatically from your real activity.`,
    actions: badge(`${fmtNumber(s?.totalXp || 0)} XP`, "badge-violet")
  }));

  if (!rules.length) {
    wrap.appendChild(emptyState({ title: "No achievements configured", message: "The Super Admin can define achievement rules in Admin → Settings.", iconName: "star" }));
    return wrap;
  }

  const grid = h("div", { class: "badge-grid" });
  for (const rule of rules) {
    const isEarned = earned.has(rule.id);
    grid.appendChild(h("div", { class: `badge-tile ${isEarned ? "earned" : ""}`.trim() },
      h("div", { class: "badge-icon" }, icon(isEarned ? "award" : "lock", { size: 20 })),
      h("b", { text: rule.name }),
      h("small", { text: rule.description || "" }),
      h("span", { class: `badge ${isEarned ? "badge-mint" : ""}`, style: "margin-top:8px", text: isEarned ? "Unlocked" : "Locked" })
    ));
  }
  wrap.appendChild(grid);

  wrap.appendChild(h("div", { class: "split-2" },
    card("", h("h3", { class: "mb-12", text: "Your progress" }),
      progressRow("Lectures completed", s?.completedLectures || 0, 50),
      progressRow("Current streak", s?.streak || 0, 30),
      progressRow("Tests submitted", s?.testsAttempted || 0, 10),
      progressRow("Study minutes", s?.studyMinutes || 0, 1200)
    ),
    card("card-accent",
      h("h3", { class: "mb-8", text: "How XP works" }),
      h("p", { class: "small muted", text: "You earn 5 XP for every minute of lecture you genuinely watch. The server verifies playback, so pausing, seeking or refreshing the page never earns XP twice." }),
      h("p", { class: "small muted mt-8", text: "A lecture counts as completed once you have watched 90% of it. Daily XP is capped to keep the leaderboard fair." })
    )
  ));

  return wrap;
}

function progressRow(label, value, target) {
  const pct = Math.min(100, Math.round(value / target * 100));
  return h("div", { class: "hbar-row" },
    h("span", { class: "truncate", text: label }),
    h("div", { class: "progress" }, h("span", { style: `width:${pct}%` })),
    h("b", { text: `${fmtNumber(value)}` })
  );
}

export { clear };
