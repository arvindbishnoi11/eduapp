/** Student test centre: listing, instructions, the exam runner and results. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { api } from "../../core/api.js";
import { toast } from "../../core/toast.js";
import { confirmDialog } from "../../core/modal.js";
import { navigate } from "../../core/router.js";
import {
  pageHead, emptyState, card, badge, tabs, alertBox, skeletonCards
} from "../../core/format-extra.js";
import { fmtDateTime, fmtDate, statusTone, countdown } from "../../core/format.js";

/* ------------------------------------------------------------------ listing */
export async function renderTests() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({
    eyebrow: "Practise with purpose",
    title: "Test centre",
    subtitle: "Live tests, upcoming schedules and your attempt history. Every result is calculated on the server.",
    actions: h("a", { class: "btn btn-soft", href: "/redeem" }, icon("key"), "Test access code")
  }));

  let filter = "all";
  const body = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Loading tests…"));
  const tabBar = tabs([
    { id: "all", label: "All tests" }, { id: "live", label: "Live now" },
    { id: "upcoming", label: "Upcoming" }, { id: "result", label: "Results out" }, { id: "closed", label: "Closed" }
  ], { onChange: item => { filter = item.id; draw(); } });
  wrap.append(tabBar, body);

  let tests = [];
  try {
    const data = await api.get("/api/content/tests");
    tests = data.items || [];
    draw();
  } catch (error) {
    clear(body);
    body.appendChild(emptyState({ title: "Could not load tests", message: error.message, error: true, iconName: "alert" }));
  }

  function draw() {
    clear(body);
    const items = tests.filter(t => filter === "all" || t.status === filter);
    if (!items.length) {
      body.appendChild(emptyState({
        title: filter === "all" ? "No tests available" : `No ${filter} tests`,
        message: filter === "all"
          ? "Tests published for your exam and class appear here. Some tests need an access code from your teacher."
          : "Check another tab, or come back later.",
        iconName: "clipboard"
      }));
      return;
    }
    for (const test of items) body.appendChild(testRow(test));
  }

  return wrap;
}

function testRow(test) {
  const questions = test.totalQuestions ? `${test.totalQuestions} questions` : "Question count not set";
  return h("div", { class: "notification-item", style: "align-items:flex-start" },
    h("span", { class: "n-icon" }, icon("clipboard")),
    h("div", { class: "grow" },
      h("b", { text: test.title }),
      h("p", { text: [test.subject, test.durationMin ? `${test.durationMin} min` : null, test.maxMarks ? `${test.maxMarks} marks` : null, test.negativeMarking ? "negative marking" : "no negative marking"].filter(Boolean).join(" · ") }),
      h("p", { class: "tiny", text: `${questions}${test.startAt ? ` · ${fmtDateTime(test.startAt)}${test.endAt ? ` → ${fmtDateTime(test.endAt)}` : ""}` : ""}` })
    ),
    h("div", { class: "stack gap-8", style: "align-items:flex-end" },
      badge(test.status === "live" ? "● LIVE" : test.status === "upcoming" ? "UPCOMING" : test.status === "result" ? "RESULT OUT" : test.status === "closed" ? "CLOSED" : test.status.toUpperCase(), statusTone(test.status), { dot: test.status === "live" }),
      test.requiresCode ? badge("Code required", "badge-amber") : null,
      h("a", { class: `btn btn-sm ${test.status === "live" ? "btn-primary" : "btn-soft"}`, href: `/tests/${test.id}` }, test.status === "live" ? "Start" : "Details", icon("arrow-right"))
    )
  );
}

/* ------------------------------------------------------------------- detail */
export async function renderTestDetail({ params }) {
  const wrap = h("div", { class: "stack gap-16" });
  let test;
  try {
    test = (await api.get(`/api/content/tests/${params.id}`)).item;
  } catch (error) {
    wrap.appendChild(emptyState({ title: "Test not available", message: error.message, error: true, iconName: "clipboard" }));
    return wrap;
  }

  wrap.appendChild(h("a", { class: "text-link tiny", href: "/tests" }, icon("arrow-left"), "All tests"));
  wrap.appendChild(pageHead({ eyebrow: "Test details", title: test.title, subtitle: test.description || "" }));

  wrap.appendChild(h("div", { class: "split-2" },
    card("",
      h("h3", { class: "mb-16", text: "Before you start" }),
      h("div", { class: "stack gap-8 small muted" },
        fact("clock", "Duration", test.durationMin ? `${test.durationMin} minutes` : "Not set"),
        fact("list", "Questions", test.totalQuestions ? `${test.totalQuestions}` : "Revealed when you start"),
        fact("trophy", "Maximum marks", test.maxMarks ? String(test.maxMarks) : "Calculated from questions"),
        test.passingMarks ? fact("target", "Passing marks", String(test.passingMarks)) : null,
        fact("percent", "Negative marking", test.negativeMarking ? "Yes — wrong answers cost marks" : "No negative marking"),
        fact("calendar", "Window", test.startAt ? `${fmtDateTime(test.startAt)} → ${test.endAt ? fmtDateTime(test.endAt) : "open"}` : "Open now"),
        test.resultAt ? fact("eye", "Result release", fmtDateTime(test.resultAt)) : null,
        fact("shield", "Grading", "Calculated on the server after you submit")
      )
    ),
    card("card-accent",
      h("h3", { class: "mb-8", text: test.status === "live" ? "This test is live" : test.status === "upcoming" ? "Starts soon" : test.status === "result" ? "Results published" : "Not accepting attempts" }),
      test.status === "upcoming" && test.startAt ? h("p", { class: "muted small", text: `Starts ${fmtDateTime(test.startAt)}. Come back then — the timer starts when you begin.` }) : null,
      test.status === "closed" ? h("p", { class: "muted small", text: "The attempt window has closed. You can still review your result if you submitted." }) : null,
      test.status === "result" ? h("p", { class: "muted small", text: "Results are published. Check your result from the results page." }) : null,
      test.requiresCode ? alertBox("This test needs an access code. Redeem it first, then start the test.", { tone: "warn" }) : null,
      test.instructions ? h("div", { class: "mt-16" }, h("h4", { class: "mb-8", text: "Instructions" }), h("p", { class: "small muted", style: "white-space:pre-line", text: test.instructions })) : null,
      h("div", { class: "row gap-8 mt-16", style: "flex-wrap:wrap" },
        test.status === "live" || test.status === "result"
          ? h("button", { class: "btn btn-primary", type: "button", onclick: () => startTest(test.id) }, "Start test", icon("arrow-right"))
          : null,
        test.requiresCode ? h("a", { class: "btn btn-soft", href: "/redeem" }, icon("key"), "Enter code") : null,
        h("a", { class: "btn btn-ghost", href: "/results" }, "My results")
      )
    )
  ));

  // Previous attempts on this test
  try {
    const attempts = await api.get("/api/content/attempts", { testId: test.id });
    const submitted = (attempts.items || []).filter(a => a.submittedAt);
    if (submitted.length) {
      wrap.appendChild(h("section", { class: "section" },
        h("h3", { class: "mb-8", text: "Your attempts" }),
        ...submitted.map(attempt => h("a", { class: "notification-item", href: `/results/${attempt.id}` },
          h("span", { class: "n-icon" }, icon("trophy")),
          h("div", { class: "grow" }, h("b", { text: `Submitted ${fmtDateTime(attempt.submittedAt)}` }),
            h("p", { text: `${attempt.correct} correct · ${attempt.incorrect} incorrect · ${attempt.unattempted} skipped` })),
          h("div", { style: "text-align:right" },
            h("b", { style: "font-family:var(--font-display)" }, `${attempt.score}/${attempt.maxMarks}`),
            h("div", null, attempt.released ? badge(`${attempt.percentage}%`, "badge-mint") : badge("Pending", "badge-amber")))
        ))
      ));
    }
  } catch { /* optional */ }

  return wrap;
}

function fact(iconName, label, value) {
  return h("div", { class: "row between gap-12" },
    h("span", { class: "row gap-8" }, icon(iconName, { size: 15 }), label),
    h("b", { style: "color:var(--text);text-align:right", text: value })
  );
}

async function startTest(testId) {
  try {
    const result = await api.post("/api/tests/attempt", { testId });
    if (result.alreadySubmitted && result.result?.id) {
      navigate(`/results/${result.result.id}`);
      return;
    }
    if (result.payload?.attemptId) {
      navigate(`/tests/${testId}/run?attempt=${encodeURIComponent(result.payload.attemptId)}`);
      return;
    }
    toast.error("Could not start this test.");
  } catch (error) {
    toast.error(error.message, { title: "Cannot start test" });
  }
}

/* ------------------------------------------------------------------- runner */
export async function renderTestRun({ params, query }) {
  const wrap = h("div", { class: "stack gap-12" });
  let payload;
  const attemptId = query.attempt;

  try {
    if (attemptId) payload = (await api.get("/api/tests/attempt", { attemptId })).payload;
    if (!payload) {
      const started = await api.post("/api/tests/attempt", { testId: params.id });
      if (started.alreadySubmitted && started.result?.id) { navigate(`/results/${started.result.id}`, { replace: true }); return wrap; }
      payload = started.payload;
      history.replaceState({}, "", `/tests/${params.id}/run?attempt=${encodeURIComponent(payload.attemptId)}`);
    }
    if (!payload) { navigate(`/tests/${params.id}`, { replace: true }); return wrap; }
  } catch (error) {
    wrap.appendChild(emptyState({ title: "Cannot open this test", message: error.message, error: true, iconName: "alert", action: h("a", { class: "btn btn-soft btn-sm", href: "/tests" }, "Back to tests") }));
    return wrap;
  }

  if (payload.submitted) {
    navigate(`/results/${payload.attemptId}`, { replace: true });
    return wrap;
  }

  const questions = payload.questions || [];
  const answers = { ...(payload.answers || {}) };
  const review = new Set();
  let current = 0;
  let timeLeft = payload.timeLeftSec;
  let dirty = false;
  let finished = false;

  const timerEl = h("span", { class: "timer", "aria-live": "off", text: countdown(timeLeft) });
  const paletteEl = h("div", { class: "palette", role: "group", "aria-label": "Question palette" });
  const questionHost = h("div");
  const answeredCount = () => Object.keys(answers).length;
  const counterEl = h("span", { class: "tiny muted" });

  const topbar = h("div", { class: "card test-topbar", style: "padding:14px 18px" },
    h("div", { class: "grow", style: "min-width:0" },
      h("b", { class: "truncate", style: "display:block", text: payload.title }),
      h("span", { class: "tiny muted", text: `${questions.length} questions${payload.negativeMarking ? " · negative marking on" : ""} · answers autosave` })
    ),
    counterEl,
    timerEl,
    h("button", { class: "btn btn-danger btn-sm", type: "button", onclick: submit }, "Submit test")
  );

  wrap.appendChild(topbar);
  wrap.appendChild(h("div", { class: "test-layout" },
    h("div", { class: "stack gap-12" }, questionHost,
      h("div", { class: "legend" },
        h("span", null, h("i", { style: "background:rgba(52,211,153,.6)" }), "Answered"),
        h("span", null, h("i", { style: "background:rgba(251,191,36,.6)" }), "Marked for review"),
        h("span", null, h("i", { style: "background:var(--surface-3)" }), "Not visited")
      )
    ),
    h("aside", { class: "card", style: "padding:16px" },
      h("h3", { class: "mb-12", text: "Question palette" }),
      paletteEl,
      h("div", { class: "row between gap-8 mt-16 tiny muted" }, h("span", { text: "Answered" }), h("b", { id: "answered-count", text: "0" })),
      h("div", { class: "alert alert-info mt-16", style: "padding:10px 12px" }, icon("info", { size: 16 }),
        h("div", { class: "tiny", text: "The test submits automatically when the timer ends." }))
    )
  ));

  function renderQuestion() {
    clear(questionHost);
    const q = questions[current];
    if (!q) return;
    const value = answers[q.id];
    const cardEl = h("div", { class: "card question-card" },
      h("div", { class: "row between gap-12 mb-16", style: "flex-wrap:wrap" },
        h("span", { class: "badge badge-violet", text: `Question ${current + 1} of ${questions.length}` }),
        h("span", { class: "row gap-8", style: "flex-wrap:wrap" },
          q.subject ? h("span", { class: "tiny muted", text: q.subject }) : null,
          q.chapter ? h("span", { class: "tiny muted", text: `· ${q.chapter}` }) : null,
          h("span", { class: "tiny muted", text: `· +${q.marks}${q.negative ? ` / −${q.negative}` : ""}` })
        )
      ),
      h("div", { class: "question-text", text: q.text })
    );
    if (q.image) cardEl.appendChild(h("img", { src: q.image, alt: "Question illustration", style: "max-width:100%;border-radius:var(--r-sm);margin-bottom:16px" }));

    const optionsHost = h("div", { class: "options" });
    cardEl.appendChild(optionsHost);

    if (q.type === "single" || q.type === "assertion") {
      for (const option of q.options) {
        const selected = value === option.key;
        const button = h("button", { class: `option ${selected ? "selected" : ""}`.trim(), type: "button", "aria-pressed": selected ? "true" : "false" },
          h("span", { class: "option-key", text: option.key }),
          h("span", { class: "grow", text: option.text })
        );
        button.addEventListener("click", () => { answers[q.id] = option.key; dirty = true; renderQuestion(); refreshChrome(); scheduleSave(); });
        optionsHost.appendChild(button);
      }
    } else if (q.type === "multiple") {
      const selected = Array.isArray(value) ? value : [];
      for (const option of q.options) {
        const isActive = selected.includes(option.key);
        const button = h("button", { class: `option ${isActive ? "selected" : ""}`.trim(), type: "button", "aria-pressed": isActive ? "true" : "false" },
          h("span", { class: "option-key", text: option.key }),
          h("span", { class: "grow", text: option.text })
        );
        button.addEventListener("click", () => {
          const next = new Set(selected);
          if (next.has(option.key)) next.delete(option.key); else next.add(option.key);
          if (next.size) answers[q.id] = [...next]; else delete answers[q.id];
          dirty = true; renderQuestion(); refreshChrome(); scheduleSave();
        });
        optionsHost.appendChild(button);
      }
    } else if (q.type === "numerical" || q.type === "integer") {
      const input = h("input", {
        class: "input", style: "max-width:240px", type: q.type === "integer" ? "number" : "text",
        inputmode: "decimal", step: q.type === "integer" ? "1" : "any", value: value ?? "", placeholder: q.type === "integer" ? "Integer answer" : "Decimal answer",
        "aria-label": "Your answer"
      });
      input.addEventListener("input", () => {
        const raw = input.value.trim();
        if (!raw) delete answers[q.id]; else answers[q.id] = raw;
        dirty = true; refreshChrome(); scheduleSave();
      });
      optionsHost.appendChild(input);
    } else if (q.type === "truefalse") {
      for (const option of [{ key: "true", text: "True" }, { key: "false", text: "False" }]) {
        const selected = String(value) === option.key;
        const button = h("button", { class: `option ${selected ? "selected" : ""}`.trim(), type: "button", "aria-pressed": selected ? "true" : "false" },
          h("span", { class: "option-key", text: option.key === "true" ? "T" : "F" }),
          h("span", { class: "grow", text: option.text })
        );
        button.addEventListener("click", () => { answers[q.id] = option.key; dirty = true; renderQuestion(); refreshChrome(); scheduleSave(); });
        optionsHost.appendChild(button);
      }
    } else if (q.type === "match") {
      const pairs = (typeof value === "string" && value) ? value.split(",").map(p => p.trim()).filter(Boolean) : [];
      const inputs = h("div", { class: "stack gap-8" });
      const rows = Math.max(q.options.length, 2);
      for (let i = 0; i < rows; i++) {
        const left = q.options[i]?.key || String.fromCharCode(65 + i);
        const input = h("input", { class: "input", placeholder: `Match for ${left} (e.g. ${left}-1)`, value: pairs[i] || "", "aria-label": `Match for ${left}` });
        input.addEventListener("input", () => {
          const values = [...inputs.querySelectorAll("input")].map(el => el.value.trim()).filter(Boolean);
          if (values.length) answers[q.id] = values.join(","); else delete answers[q.id];
          dirty = true; refreshChrome(); scheduleSave();
        });
        inputs.appendChild(h("div", { class: "row gap-8" }, h("span", { class: "option-key", text: left }), h("div", { class: "grow" }, input)));
      }
      optionsHost.appendChild(inputs);
      optionsHost.appendChild(h("p", { class: "tiny faint", text: "Enter each pair as LEFT-RIGHT, for example A-1. Separate pairs with commas." }));
    }

    const actions = h("div", { class: "test-actions" },
      h("button", { class: "btn btn-ghost", type: "button", onclick: () => { delete answers[q.id]; dirty = true; renderQuestion(); refreshChrome(); scheduleSave(); }, disabled: value === undefined }, icon("x"), "Clear response"),
      h("button", { class: `btn btn-soft ${review.has(q.id) ? "btn-primary" : ""}`.trim(), type: "button", onclick: () => { review.has(q.id) ? review.delete(q.id) : review.add(q.id); renderQuestion(); renderPalette(); } }, icon("flag"), review.has(q.id) ? "Marked for review" : "Mark for review"),
      current > 0 ? h("button", { class: "btn btn-soft", type: "button", onclick: () => go(current - 1) }, icon("chevron-left"), "Previous") : null,
      h("button", { class: "btn btn-primary", type: "button", onclick: () => go(Math.min(questions.length - 1, current + 1)) }, "Save & next", icon("chevron-right"))
    );
    cardEl.appendChild(actions);
    questionHost.appendChild(cardEl);
  }

  function renderPalette() {
    clear(paletteEl);
    questions.forEach((q, i) => {
      const answered = answers[q.id] !== undefined;
      const button = h("button", {
        type: "button",
        class: `${answered ? "answered" : ""} ${review.has(q.id) ? "review" : ""} ${i === current ? "current" : ""}`.trim(),
        "aria-label": `Question ${i + 1}${answered ? ", answered" : ""}${review.has(q.id) ? ", marked for review" : ""}`,
        onclick: () => go(i)
      }, String(i + 1));
      paletteEl.appendChild(button);
    });
  }

  function refreshChrome() {
    counterEl.textContent = `${answeredCount()} answered`;
    const counter = document.getElementById("answered-count");
    if (counter) counter.textContent = String(answeredCount());
  }

  function go(index) {
    current = Math.max(0, Math.min(questions.length - 1, index));
    renderQuestion();
    renderPalette();
    refreshChrome();
    save();
  }

  let saveTimer;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 1200);
  }
  async function save() {
    if (finished || !dirty) return;
    dirty = false;
    try {
      const result = await api.put("/api/tests/attempt", { attemptId: payload.attemptId, answers, timeSpentSec: payload.durationMin * 60 - timeLeft });
      if (result.expired || result.submitted) { finished = true; clearInterval(tick); navigate(`/results/${payload.attemptId}`, { replace: true }); return; }
      timeLeft = result.timeLeftSec ?? timeLeft;
    } catch (error) {
      dirty = true;
      if (error.status === 403 || error.status === 404) {
        toast.error(error.message);
        clearInterval(tick);
        navigate("/tests", { replace: true });
      }
    }
  }

  async function submit() {
    if (finished) return;
    const remaining = questions.length - answeredCount();
    const confirmed = await confirmDialog({
      title: "Submit this test?",
      message: remaining > 0
        ? `You have ${remaining} question${remaining === 1 ? "" : "s"} without an answer. Unanswered questions score zero${payload.negativeMarking ? " (no negative marking)" : ""}.`
        : "All questions are answered. You cannot change anything after submitting.",
      confirmText: "Submit test"
    });
    if (!confirmed) return;
    await save();
    await finalize(false);
  }

  async function finalize(auto) {
    if (finished) return;
    finished = true;
    clearInterval(tick);
    try {
      const result = await api.post("/api/tests/submit", { attemptId: payload.attemptId, answers });
      if (auto) toast.info("Time is up — your test was submitted automatically.");
      navigate(`/results/${result.result.id}`, { replace: true });
    } catch (error) {
      finished = false;
      toast.error(error.message, { title: "Could not submit" });
    }
  }

  const tick = setInterval(() => {
    timeLeft--;
    timerEl.textContent = countdown(timeLeft);
    timerEl.classList.toggle("warn", timeLeft <= 300 && timeLeft > 60);
    timerEl.classList.toggle("danger", timeLeft <= 60);
    if (timeLeft <= 0) { clearInterval(tick); finalize(true); }
  }, 1000);

  wrap.__cleanup = () => clearInterval(tick);
  window.addEventListener("beforeunload", event => {
    if (!finished && dirty) { event.preventDefault(); event.returnValue = ""; }
  });

  renderQuestion();
  renderPalette();
  refreshChrome();
  return wrap;
}

/* ------------------------------------------------------------------ results */
export async function renderResults() {
  const wrap = h("div", { class: "stack gap-16" });
  wrap.appendChild(pageHead({ eyebrow: "Track your growth", title: "Your results", subtitle: "Every submitted attempt with server-calculated marks, accuracy and rank." }));
  const body = h("div", { class: "stack gap-8" }, h("p", { class: "muted small" }, "Loading results…"));
  wrap.appendChild(body);

  try {
    const data = await api.get("/api/content/attempts");
    const items = (data.items || []).filter(a => a.submittedAt);
    const summary = data.summary;
    clear(body);
    if (summary) {
      body.appendChild(h("div", { class: "stat-grid" },
        statTile("Attempts", summary.attempted),
        statTile("Average score", summary.average === null ? "—" : `${summary.average}%`),
        statTile("Best score", summary.best === null ? "—" : `${summary.best}%`)
      ));
    }
    if (!items.length) {
      body.appendChild(emptyState({ title: "No results yet", message: "Submit a test and your graded result appears here instantly (or when your teacher releases it).", iconName: "trophy", action: h("a", { class: "btn btn-primary btn-sm", href: "/tests" }, "Browse tests") }));
      return wrap;
    }
    for (const attempt of items) body.appendChild(h("a", { class: "notification-item", href: `/results/${attempt.id}` },
      h("span", { class: "n-icon" }, icon("trophy")),
      h("div", { class: "grow" },
        h("b", { text: attempt.testTitle || "Test" }),
        h("p", { text: `${fmtDateTime(attempt.submittedAt)} · ${attempt.correct} correct · ${attempt.incorrect} incorrect · ${attempt.unattempted} skipped` }),
        attempt.rank ? h("p", { class: "tiny", text: `Rank ${attempt.rank} of ${attempt.rank ? "" : ""}${attempt.percentile !== null ? ` · ${attempt.percentile} percentile` : ""}` }) : null
      ),
      h("div", { style: "text-align:right" },
        h("b", { style: "font-family:var(--font-display);font-size:1.1rem" }, `${attempt.score}/${attempt.maxMarks}`),
        attempt.released ? badge(`${attempt.percentage}%`, "badge-mint") : badge("Result pending", "badge-amber")
      )
    ));
  } catch (error) {
    clear(body);
    body.appendChild(emptyState({ title: "Could not load results", message: error.message, error: true, iconName: "alert" }));
  }
  return wrap;
}

function statTile(label, value) {
  return h("div", { class: "card stat-card" },
    h("small", { text: label }),
    h("strong", { text: String(value) })
  );
}

export async function renderResultDetail({ params }) {
  const wrap = h("div", { class: "stack gap-16" });
  let attempt;
  try {
    attempt = (await api.get(`/api/content/attempts/${params.id}`)).item;
  } catch (error) {
    wrap.appendChild(emptyState({ title: "Result not available", message: error.message, error: true, iconName: "trophy" }));
    return wrap;
  }

  wrap.appendChild(h("a", { class: "text-link tiny", href: "/results" }, icon("arrow-left"), "All results"));
  wrap.appendChild(pageHead({ eyebrow: "Result", title: attempt.testTitle || "Test", subtitle: `Submitted ${fmtDateTime(attempt.submittedAt)}` }));

  if (!attempt.released) {
    wrap.appendChild(alertBox("Your teacher has not released the detailed result yet. Your score is recorded and the full solution view unlocks as soon as results are published.", { tone: "warn", title: "Result pending release" }));
  }

  wrap.appendChild(h("div", { class: "card result-hero" },
    h("p", { class: "eyebrow", style: "justify-content:center", text: attempt.released ? "Your score" : "Recorded score" }),
    h("div", { class: "result-score gradient-text", text: `${attempt.score}` }),
    h("p", { class: "muted", text: `out of ${attempt.maxMarks} marks · ${attempt.percentage}%` }),
    h("div", { class: "result-breakdown" },
      h("div", null, h("b", { text: String(attempt.correct) }), h("small", { text: "Correct" })),
      h("div", null, h("b", { text: String(attempt.incorrect) }), h("small", { text: "Incorrect" })),
      h("div", null, h("b", { text: String(attempt.unattempted) }), h("small", { text: "Skipped" })),
      h("div", null, h("b", { text: `${attempt.accuracy}%` }), h("small", { text: "Accuracy" })),
      h("div", null, h("b", { text: attempt.rank ? `#${attempt.rank}` : "—" }), h("small", { text: "Rank" })),
      h("div", null, h("b", { text: attempt.percentile !== null && attempt.percentile !== undefined ? `${attempt.percentile}` : "—" }), h("small", { text: "Percentile" }))
    ),
    (attempt.rank === null || attempt.percentile === null) && attempt.released
      ? h("p", { class: "tiny faint mt-16", text: "Rank and percentile appear once at least five comparable attempts exist — they are never estimated." })
      : null
  ));

  if (attempt.subjectSummary && Object.keys(attempt.subjectSummary).length) {
    wrap.appendChild(h("div", { class: "split-2" },
      card("", h("h3", { class: "mb-12", text: "Subject-wise performance" }), ...Object.entries(attempt.subjectSummary).map(([subject, value]) =>
        h("div", { class: "hbar-row" },
          h("span", { class: "truncate", text: subject }),
          h("div", { class: "progress" }, h("span", { style: `width:${value.max ? Math.round(value.marks / value.max * 100) : 0}%` })),
          h("b", { text: `${value.marks}/${value.max}` })
        ))),
      card("", h("h3", { class: "mb-12", text: "Chapter-wise performance" }), ...Object.entries(attempt.chapterSummary || {}).slice(0, 8).map(([chapter, value]) =>
        h("div", { class: "hbar-row" },
          h("span", { class: "truncate", text: chapter }),
          h("div", { class: "progress" }, h("span", { style: `width:${value.max ? Math.round(value.marks / value.max * 100) : 0}%` })),
          h("b", { text: `${value.marks}/${value.max}` })
        )))
    ));
  }

  const detail = attempt.detail;
  if (Array.isArray(detail) && detail.length && attempt.released) {
    wrap.appendChild(h("section", { class: "section" },
      h("h3", { class: "mb-12", text: "Question-wise review" }),
      ...detail.map((item, index) => h("div", { class: `review-item ${item.correct ? "correct" : item.attempted ? "wrong" : "skipped"}` },
        h("div", { class: "row between gap-12 mb-8" },
          h("b", { text: `Q${item.number || index + 1}. ${item.subject || ""}${item.chapter ? ` · ${item.chapter}` : ""}` }),
          badge(item.correct ? "Correct" : item.partial ? "Partial" : item.attempted ? "Incorrect" : "Skipped", item.correct ? "badge-mint" : item.attempted ? "badge-rose" : ""),
          h("span", { class: "tiny muted", text: `${item.awarded >= 0 ? "+" : ""}${item.awarded} / ${item.maxMarks}` })
        ),
        item.explanation ? h("p", { class: "small muted", style: "white-space:pre-line", text: item.explanation }) : null,
        item.correctAnswer !== null && item.correctAnswer !== undefined
          ? h("p", { class: "small", text: `Correct answer: ${formatAnswer(item.correctAnswer)}` })
          : null
      ))
    ));
  } else if (Array.isArray(detail) && detail.length && !attempt.released) {
    wrap.appendChild(alertBox("Detailed solutions unlock when the result is released.", { tone: "info" }));
  }

  return wrap;
}

function formatAnswer(value) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export { fmtDate, skeletonCards };
