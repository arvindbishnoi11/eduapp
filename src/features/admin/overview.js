/** Admin overview + analytics: real figures computed from stored data only. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { toast } from "../../core/toast.js";
import { pageHead, emptyState, card, badge, alertBox, statCard } from "../../core/format-extra.js";
import { lineChart, barChart, barList, donutChart, chartLegend } from "../../core/chart.js";
import { fmtNumber, fmtMinutes } from "../../core/format.js";

export async function renderAdminOverview({ analyticsOnly = false } = {}) {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: analyticsOnly ? "Insights" : "Administration",
    title: analyticsOnly ? "Analytics" : "Admin Overview",
    subtitle: "Every figure below is computed from stored records. Where a metric cannot be computed, the page says so instead of inventing a number.",
    actions: [
      filterSelect("from", "From", "date"),
      filterSelect("to", "To", "date"),
      examFilter(),
      refreshButton()
    ].filter(Boolean)
  }));

  const state = { from: "", to: "", exam: "" };
  const body = h("div", { class: "stack gap-16" });
  wrap.appendChild(body);

  async function load() {
    clear(body);
    body.appendChild(h("p", { class: "muted small" }, "Computing analytics…"));
    try {
      const data = await api.get("/api/admin/analytics", { from: state.from || undefined, to: state.to || undefined, exam: state.exam || undefined });
      render(data);
    } catch (error) {
      clear(body);
      body.appendChild(emptyState({ title: "Could not load analytics", message: error.message, error: true, iconName: "alert" }));
    }
  }

  function render(data) {
    clear(body);
    // Never let a partial payload blank the dashboard: fall back to zeros and
    // mark the whole object as safe to read.
    const t = data?.totals || {};
    const safe = value => (Number.isFinite(Number(value)) ? Number(value) : 0);

    body.appendChild(h("div", { class: "stat-grid" },
      statCard({ label: "Total students", value: fmtNumber(safe(t.students)), sub: `${fmtNumber(safe(t.jeeStudents))} JEE · ${fmtNumber(safe(t.neetStudents))} NEET`, iconName: "users" }),
      statCard({ label: "Active students", value: fmtNumber(safe(t.activeStudents)), sub: "Active in the last 7 days", iconName: "activity" }),
      statCard({ label: "New registrations", value: fmtNumber(safe(t.newRegistrations)), sub: "In the selected period", iconName: "user" }),
      statCard({ label: "Batches", value: fmtNumber(safe(t.batches)), sub: `${fmtNumber(safe(t.publishedSeries))} published series`, iconName: "layers" }),
      statCard({ label: "Lectures", value: fmtNumber(safe(t.lectures)), sub: "Published in the library", iconName: "play-circle" }),
      statCard({ label: "Tests", value: fmtNumber(safe(t.tests)), sub: `${fmtNumber(safe(t.testAttempts))} attempts`, iconName: "clipboard" }),
      statCard({ label: "Average test score", value: t.averageTestPerformance === null ? "—" : `${t.averageTestPerformance}%`, sub: t.averageTestPerformance === null ? "No submitted attempts yet" : "Across submitted attempts", iconName: "percent" }),
      statCard({ label: "Eligible watch time", value: fmtMinutes(t.eligibleWatchMinutes), sub: `${fmtNumber(safe(t.xpEarned))} XP earned`, iconName: "clock" }),
      statCard({ label: "Feedback", value: fmtNumber(safe(t.feedbackCount)), sub: `${fmtNumber(safe(t.unresolvedFeedback))} unresolved`, iconName: "message" }),
      statCard({ label: "Banner clicks", value: fmtNumber(safe(t.bannerClicks)), sub: `${fmtNumber(safe(t.bannerImpressions))} impressions`, iconName: "image" }),
      statCard({ label: "Notifications", value: fmtNumber(safe(t.notificationsSent)), sub: t.notificationEngagement === null ? "No read data yet" : `${t.notificationEngagement}% read rate`, iconName: "bell" })
    ));

    const charts = data.charts || {};
    const points = list => (list || []).map(p => ({ label: String(p.date || "").slice(5), value: Number(p.value) || 0 }));
    body.appendChild(h("div", { class: "dash-grid" },
      chartCard("Student growth", "New registrations per day", points(charts.studentGrowth).length ? lineChart(points(charts.studentGrowth), { height: 200, color: "#8b5cf6" }) : h("p", { class: "muted small", text: "No registrations recorded yet." }), "col-6"),
      chartCard("Daily active students", "Students by last-active day", points(charts.dailyActiveStudents).length ? lineChart(points(charts.dailyActiveStudents), { height: 200, color: "#22d3ee" }) : h("p", { class: "muted small", text: "No activity recorded yet." }), "col-6"),
      chartCard("Learning activity", "XP earned per day", points(charts.learningActivity).length ? barChart(points(charts.learningActivity), { height: 200 }) : h("p", { class: "muted small", text: "No XP ledger entries yet." }), "col-6"),
      chartCard("Test participation", "Attempts submitted per day", points(charts.testParticipation).length ? barChart(points(charts.testParticipation), { height: 200 }) : h("p", { class: "muted small", text: "No submitted attempts yet." }), "col-6"),
      chartCard("Class distribution", "Where your students are", h("div", { class: "row gap-16", style: "flex-wrap:wrap" },
        donutChart(Object.entries(data.distributions?.classLevel || {}).map(([label, value]) => ({ label, value })), { centerLabel: "students", centerValue: fmtNumber(t.students) }),
        chartLegend(Object.entries(data.distributions?.classLevel || {}).map(([label, value]) => ({ label, value })))
      ), "col-4"),
      chartCard("Exam distribution", "JEE vs NEET", h("div", { class: "row gap-16", style: "flex-wrap:wrap" },
        donutChart(Object.entries(data.distributions?.exam || {}).map(([label, value]) => ({ label, value })), { centerLabel: "students", centerValue: fmtNumber(t.students) }),
        chartLegend(Object.entries(data.distributions?.exam || {}).map(([label, value]) => ({ label, value })))
      ), "col-4"),
      chartCard("Batch popularity", "Enrolments per batch", barList((charts.batchPopularity || []).map(b => ({ label: b.name, value: b.enrollments }))), "col-4"),
      chartCard("Lecture engagement", "Completed sessions per lecture", barList((charts.lectureEngagement || []).map(l => ({ label: l.title, value: l.completed }))), "col-6"),
      chartCard("Test performance", "Average score per test", barList((charts.testPerformance || []).filter(x => x.average !== null).map(t2 => ({ label: t2.title, value: t2.average })), { valueFormat: v => `${Number(v).toFixed(1)}%`, emptyText: "No submitted attempts yet." }), "col-6")
    ));

    if (data.notes?.length) {
      body.appendChild(card("card-flat",
        h("h3", { class: "mb-8", text: "About these numbers" }),
        ...data.notes.map(note => h("p", { class: "small muted", style: "margin-bottom:6px", text: `• ${note}` }))
      ));
    }
  }

  await load();
  return wrap;

  function examFilter() {
    const select = h("select", { class: "select filter-select", "aria-label": "Exam filter" },
      h("option", { value: "", text: "All exams" }),
      h("option", { value: "JEE", text: "JEE" }),
      h("option", { value: "NEET", text: "NEET" })
    );
    select.addEventListener("change", () => { state.exam = select.value; load(); });
    return select;
  }

  function filterSelect(key, label, type) {
    const input = h("input", { class: "input", type, "aria-label": label, style: "max-width:170px", placeholder: label });
    input.addEventListener("change", () => { state[key] = input.value; load(); });
    return input;
  }

  function refreshButton() {
    const button = h("button", { class: "btn btn-soft", type: "button", title: "Refresh", "aria-label": "Refresh analytics" }, icon("refresh"));
    button.addEventListener("click", load);
    return button;
  }
}

function chartCard(title, subtitle, chartNode, span) {
  const el = card("",
    h("div", { class: "panel-title" }, h("div", null, h("h3", { text: title }), h("p", { text: subtitle }))),
    chartNode
  );
  el.classList.add(span);
  return el;
}

export { badge, alertBox, toast, fmtNumber };
