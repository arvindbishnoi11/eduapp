import { withApi, audit, studentProfile, studentStats } from "../../_lib/context.js";
import { can } from "../../_lib/rbac.js";
import { badRequest, forbidden, notFound } from "../../_lib/http.js";
import { cleanText, oneOf, optionalText, toNumber } from "../../_lib/validate.js";
import { publicStudent } from "../../_lib/serialize.js";

/**
 * /api/admin/students
 *   GET  ?search=&exam=&classLevel=&status=&limit=&offset=   list + search
 *   GET  ?uid=…                                              one student (with progress detail)
 *   PUT  { uid, name?, exam?, classLevel?, status? }         edit / suspend / reactivate
 *
 * Private fields of other students are never exposed to non-admins; students
 * cannot call this route at all.
 */
export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"] }, async (ctx) => {
    const { repo, principal, query } = ctx;
    if (!can(principal, "students.view")) throw forbidden("You need the 'View students' permission.", "FORBIDDEN");
    const search = cleanText(query.get("search"), { max: 80 }).toLowerCase();
    if (search && !can(principal, "students.search")) throw forbidden("You need the 'Search students' permission.", "FORBIDDEN");

    const uid = cleanText(query.get("uid"), { max: 64 });
    if (uid) {
      const row = await repo.find("Students", uid);
      if (!row) throw notFound("Student not found.");
      // The detail drawer needs four collections: fetch them in parallel.
      const [sessions, attempts, enrollments, feedback] = await Promise.all([
        repo.findBy("WatchSessions", "StudentUid", uid),
        repo.findBy("Attempts", "StudentUid", uid),
        repo.findBy("Enrollments", "StudentUid", uid),
        repo.findBy("Feedback", "StudentUid", uid)
      ]);
      return {
        student: {
          ...studentProfile(row, { uid, email: row.Email, displayName: row.Name, role: "student", isAdmin: false, superAdmin: false, permissions: [] }),
          email: row.Email,
          status: row.Status || "active",
          createdAt: row.CreatedAt || "",
          lastActiveDate: row.LastActiveDate || "",
          uid
        },
        stats: studentStats(row),
        watchSessions: sessions.map(s => ({
          lectureId: s.LectureId, watchedSeconds: Number(s.WatchedSeconds) || 0,
          completed: String(s.Completed).toLowerCase() === "true", updatedAt: s.UpdatedAt || ""
        })),
        attempts: attempts.map(a => ({
          id: a.ID, testId: a.TestId, testTitle: a.TestTitle, score: Number(a.Score) || 0,
          maxMarks: Number(a.MaxMarks) || 0, percentage: Number(a.Percentage) || 0,
          submittedAt: a.SubmittedAt || "", status: a.Status || ""
        })),
        enrollments: enrollments.map(e => ({ batchId: e.BatchId, source: e.Source, enrolledAt: e.EnrolledAt })),
        feedbackCount: feedback.length
      };
    }

    const exam = cleanText(query.get("exam"), { max: 20 });
    const classLevel = cleanText(query.get("classLevel") || query.get("class"), { max: 20 });
    const status = cleanText(query.get("status"), { max: 20 });
    const limit = Math.min(200, Number(query.get("limit")) || 50);
    const offset = Math.max(0, Number(query.get("offset")) || 0);

    let rows = await repo.all("Students");
    if (exam) rows = rows.filter(r => String(r.Exam || "").toUpperCase() === exam.toUpperCase());
    if (classLevel) rows = rows.filter(r => String(r.Class || "").toLowerCase() === classLevel.toLowerCase());
    if (status) rows = rows.filter(r => String(r.Status || "active").toLowerCase() === status.toLowerCase());
    if (search) {
      rows = rows.filter(r => [r.Name, r.Email, r.ID].join(" ").toLowerCase().includes(search));
    }
    rows.sort((a, b) => String(b.CreatedAt || "").localeCompare(String(a.CreatedAt || "")));
    return {
      students: rows.slice(offset, offset + limit).map(r => ({ ...publicStudent(r), email: r.Email, status: r.Status || "active", createdAt: r.CreatedAt || "", lastActiveDate: r.LastActiveDate || "", onboarded: String(r.Onboarded).toLowerCase() === "true" })),
      total: rows.length,
      limit,
      offset
    };
  });

export const onRequestPut = (request, env) =>
  withApi(request, env, { methods: ["PUT"] }, async (ctx) => {
    const { repo, principal, body } = ctx;
    const uid = cleanText(body.uid, { max: 64 });
    if (!uid) throw badRequest("uid is required.", "VALIDATION");
    const row = await repo.find("Students", uid);
    if (!row) throw notFound("Student not found.");
    if (!can(principal, "students.edit")) throw forbidden("You need the 'Edit student profile' permission.", "FORBIDDEN");

    const patch = { ...row };
    if (body.name !== undefined) patch.Name = cleanText(body.name, { max: 60 }) || row.Name;
    if (body.exam !== undefined) patch.Exam = body.exam ? oneOf(body.exam, ["JEE", "NEET"], "Exam") : "";
    if (body.classLevel !== undefined) patch.Class = body.classLevel ? oneOf(body.classLevel, ["Class 11", "Class 12", "Dropper"], "Class") : "";
    if (body.dailyGoalMinutes !== undefined) patch.DailyGoalMinutes = String(toNumber(body.dailyGoalMinutes, "Daily goal", { min: 5, max: 960, integer: true, fallback: 60 }));

    if (body.status !== undefined) {
      if (!can(principal, "students.suspend")) throw forbidden("You need the 'Suspend students' permission.", "FORBIDDEN");
      const next = oneOf(body.status, ["active", "suspended"], "Status");
      patch.Status = next;
      await audit(repo, principal, next === "suspended" ? "student.suspend" : "student.reactivate", { targetType: "student", targetId: uid, ip: ctx.ip });
    }
    const saved = await repo.put("Students", patch);
    await audit(repo, principal, "student.update", { targetType: "student", targetId: uid, detail: { fields: Object.keys(body) }, ip: ctx.ip });
    return { student: publicStudent(saved), email: saved.Email, status: saved.Status };
  });

export { optionalText };
