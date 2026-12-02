import { withApi } from "../../_lib/context.js";
import { can } from "../../_lib/rbac.js";
import { forbidden } from "../../_lib/http.js";
import { cleanText } from "../../_lib/validate.js";

/**
 * GET /api/admin/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD&exam=&classLevel=&batchId=
 * Every number here is computed from real stored rows. Where a metric cannot be
 * computed from available data the response says so in `notes` instead of
 * inventing a figure.
 */
export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"] }, async (ctx) => {
    const { repo, principal, query } = ctx;
    if (!can(principal, "analytics.view")) throw forbidden("You need the 'View platform analytics' permission.", "FORBIDDEN");

    const from = cleanText(query.get("from"), { max: 20 });
    const to = cleanText(query.get("to"), { max: 20 });
    const exam = cleanText(query.get("exam"), { max: 20 }).toUpperCase();
    const classLevel = cleanText(query.get("classLevel") || query.get("class"), { max: 20 }).toLowerCase();
    const batchId = cleanText(query.get("batchId"), { max: 64 });
    const notes = [];

    const inRange = iso => {
      const day = String(iso || "").slice(0, 10);
      if (!day) return false;
      if (from && day < from) return false;
      if (to && day > to) return false;
      return true;
    };

    // Fetch every tab the dashboard needs in one parallel burst. Each tab is
    // cached per isolate, so a warm dashboard costs a single round of requests
    // instead of fourteen sequential Google Sheets round-trips.
    const tabRows = await repo.allMany([
      "Students", "Batches", "Series", "Lectures", "Tests", "Attempts", "WatchSessions",
      "XpLedger", "Enrollments", "Feedback", "Banners", "Notifications", "NotificationReads"
    ]);
    const studentRows = tabRows.get("Students") || [];
    const batchRows = tabRows.get("Batches") || [];
    const seriesRows = tabRows.get("Series") || [];
    const lectureRows = tabRows.get("Lectures") || [];
    const testRows = tabRows.get("Tests") || [];
    const attemptRows = tabRows.get("Attempts") || [];
    const sessionRows = tabRows.get("WatchSessions") || [];
    const ledgerRows = tabRows.get("XpLedger") || [];
    const enrollmentRows = tabRows.get("Enrollments") || [];
    const feedback = tabRows.get("Feedback") || [];
    const banners = tabRows.get("Banners") || [];
    const notifications = tabRows.get("Notifications") || [];
    const notificationReads = tabRows.get("NotificationReads") || [];

    let students = studentRows.filter(s => s.ID);
    if (exam) students = students.filter(s => String(s.Exam || "").toUpperCase() === exam);
    if (classLevel) students = students.filter(s => String(s.Class || "").toLowerCase() === classLevel);
    const studentIds = new Set(students.map(s => s.ID));

    let batches = batchRows;
    let series = seriesRows;
    let lectures = lectureRows;
    let tests = testRows;
    let attempts = attemptRows;
    let sessions = sessionRows;
    let ledger = ledgerRows;
    let enrollments = enrollmentRows;

    if (batchId) {
      const batchStudentIds = new Set(enrollments.filter(e => e.BatchId === batchId).map(e => e.StudentUid));
      batches = batches.filter(b => b.ID === batchId);
      series = series.filter(s => s.BatchId === batchId);
      lectures = lectures.filter(l => l.BatchId === batchId);
      tests = tests.filter(t => t.BatchId === batchId);
      attempts = attempts.filter(a => batchStudentIds.has(a.StudentUid));
      sessions = sessions.filter(s => batchStudentIds.has(s.StudentUid));
      ledger = ledger.filter(l => batchStudentIds.has(l.StudentUid));
    } else {
      attempts = attempts.filter(a => studentIds.has(a.StudentUid));
      sessions = sessions.filter(s => studentIds.has(s.StudentUid));
      ledger = ledger.filter(l => studentIds.has(l.StudentUid));
    }

    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    const activeStudents = students.filter(s => String(s.LastActiveDate || "") >= weekAgo).length;
    const newRegistrations = students.filter(s => inRange(s.CreatedAt)).length;

    const byDay = (rows, dateFn) => {
      const map = new Map();
      for (const row of rows) {
        const day = String(dateFn(row) || "").slice(0, 10);
        if (!day || !inRange(day)) continue;
        map.set(day, (map.get(day) || 0) + 1);
      }
      return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, value]) => ({ date, value }));
    };

    const classDistribution = {};
    for (const s of students) {
      const key = s.Class || "Unspecified";
      classDistribution[key] = (classDistribution[key] || 0) + 1;
    }
    const examDistribution = {};
    for (const s of students) {
      const key = s.Exam || "Unspecified";
      examDistribution[key] = (examDistribution[key] || 0) + 1;
    }

    const submittedAttempts = attempts.filter(a => String(a.Status) === "submitted" && a.Score !== "");
    const avgPerformance = submittedAttempts.length
      ? Math.round(submittedAttempts.reduce((sum, a) => sum + (Number(a.Percentage) || 0), 0) / submittedAttempts.length * 10) / 10
      : null;

    const watchSeconds = sessions.reduce((sum, s) => sum + (Number(s.WatchedSeconds) || 0), 0);
    const totalXp = ledger.reduce((sum, l) => sum + (Number(l.XP) || 0), 0);
    const totalXpFromProfiles = students.reduce((sum, s) => sum + (Number(s.TotalXP) || 0), 0);

    // Lecture engagement: completed sessions per lecture.
    const lectureEngagement = new Map();
    const lectureTitles = new Map(lectures.map(l => [l.ID, l.Title]));
    for (const s of sessions) {
      const entry = lectureEngagement.get(s.LectureId) || { lectureId: s.LectureId, sessions: 0, completed: 0, seconds: 0 };
      entry.sessions++;
      entry.seconds += Number(s.WatchedSeconds) || 0;
      if (String(s.Completed).toLowerCase() === "true") entry.completed++;
      lectureEngagement.set(s.LectureId, entry);
    }
    const topLectures = [...lectureEngagement.values()]
      .sort((a, b) => b.completed - a.completed || b.seconds - a.seconds)
      .slice(0, 8)
      .map(e => ({ ...e, title: lectureTitles.get(e.lectureId) || "Deleted lecture" }));

    // Batch popularity: enrolments + published content per batch.
    const batchPopularity = batches.map(b => ({
      batchId: b.ID, name: b.Name,
      enrollments: enrollments.filter(e => e.BatchId === b.ID).length,
      series: series.filter(s => s.BatchId === b.ID).length,
      lectures: lectures.filter(l => l.BatchId === b.ID).length,
      tests: tests.filter(t => t.BatchId === b.ID).length
    })).sort((a, b) => b.enrollments - a.enrollments || b.lectures - a.lectures);

    // Test performance per test.
    const testTitles = new Map(tests.map(t => [t.ID, t["Test Name"] || "Test"]));
    const testPerformance = tests.map(t => {
      const rows = submittedAttempts.filter(a => a.TestId === t.ID);
      return {
        testId: t.ID, title: testTitles.get(t.ID),
        attempts: rows.length,
        average: rows.length ? Math.round(rows.reduce((s, a) => s + (Number(a.Percentage) || 0), 0) / rows.length * 10) / 10 : null
      };
    }).filter(t => t.attempts > 0);

    const unresolvedFeedback = feedback.filter(f => !["Resolved", "Rejected"].includes(String(f.Status))).length;
    const bannerClicks = banners.reduce((s, b) => s + (Number(b.Clicks) || 0), 0);
    const bannerImpressions = banners.reduce((s, b) => s + (Number(b.Impressions) || 0), 0);
    const sentNotifications = notifications.filter(n => String(n.Status).toLowerCase() !== "draft");
    const readCount = sentNotifications.length
      ? notificationReads.filter(r => sentNotifications.some(n => n.ID === r.NotificationId)).length
      : 0;

    if (!banners.some(b => Number(b.Impressions) > 0)) notes.push("Banner impressions are only counted when the banner component reports them; no impressions have been recorded yet.");
    if (!ledger.length) notes.push("XP ledger is empty — no lecture watch time has been credited in this period.");
    if (!submittedAttempts.length) notes.push("No submitted test attempts in the selected period, so participation and performance charts are empty.");
    if (!students.some(s => s.CreatedAt)) notes.push("Some student rows have no CreatedAt value, so the growth chart may under-count older accounts.");
    if (totalXp !== totalXpFromProfiles) notes.push("XP ledger total differs from profile totals (ledger covers only retained rows within the selected filters).");

    return {
      range: { from: from || null, to: to || null, exam: exam || null, classLevel: classLevel || null, batchId: batchId || null },
      generatedAt: new Date().toISOString(),
      totals: {
        students: students.length,
        activeStudents,
        newRegistrations,
        jeeStudents: students.filter(s => String(s.Exam).toUpperCase() === "JEE").length,
        neetStudents: students.filter(s => String(s.Exam).toUpperCase() === "NEET").length,
        batches: batches.length,
        publishedSeries: series.filter(s => String(s.Status).toLowerCase() === "published").length,
        lectures: lectures.length,
        tests: tests.length,
        testAttempts: attempts.length,
        submittedAttempts: submittedAttempts.length,
        averageTestPerformance: avgPerformance,
        eligibleWatchMinutes: Math.round(watchSeconds / 60),
        xpEarned: totalXp,
        feedbackCount: feedback.length,
        unresolvedFeedback,
        bannerImpressions,
        bannerClicks,
        notificationsSent: sentNotifications.length,
        notificationReads: readCount,
        notificationEngagement: sentNotifications.length ? Math.round(readCount / sentNotifications.length * 100) : null
      },
      charts: {
        studentGrowth: byDay(students, s => s.CreatedAt),
        dailyActiveStudents: byDay(students, s => s.LastActiveDate),
        learningActivity: byDay(ledger, l => l.Date),
        testParticipation: byDay(attempts, a => a.SubmittedAt),
        testPerformance,
        lectureEngagement: topLectures,
        batchPopularity
      },
      distributions: { classLevel: classDistribution, exam: examDistribution },
      notes
    };
  });
