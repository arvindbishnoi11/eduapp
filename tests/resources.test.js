import { test } from "node:test";
import assert from "node:assert/strict";
import { RESOURCES, studentCanSeeBatch, matchesAudience, inWindow } from "../functions/_lib/resources.js";
import { adminQuestion, adminTest, publicAttempt, publicTest } from "../functions/_lib/serialize.js";

test("codes: partial update keeps existing limits, one-time flag, expiry and notes", () => {
  const existing = { ID: "cod_1", Code: "ABCD1234", BatchId: "bat_1", MaxUses: "10", OneTime: "true", ExpiresAt: "2027-01-01T00:00:00.000Z", Active: "true", Notes: "keep me" };
  const patch = RESOURCES.codes.parse({ active: false }, existing, {}, { partial: true });
  assert.equal(patch.Active, "false");
  assert.equal(patch.Code, "ABCD1234");
  assert.equal(patch.MaxUses, "10");
  assert.equal(patch.OneTime, "true");
  assert.equal(patch.ExpiresAt, "2027-01-01T00:00:00.000Z");
  assert.equal(patch.Notes, "keep me");
  assert.equal(patch.BatchId, "bat_1");
});

test("codes: creating without a scope is rejected; custom codes are upper-cased and cleaned", () => {
  assert.throws(() => RESOURCES.codes.parse({ maxUses: 5 }, null, {}), /unlocks/i);
  const created = RESOURCES.codes.parse({ batchId: "bat_9", code: "ab cd-12!", maxUses: 3 }, null, {});
  assert.equal(created.Code, "ABCD12");
  assert.equal(created.MaxUses, "3");
  assert.equal(created.OneTime, "false");
});

test("banners: partial update preserves schedule, audience and new-tab flag", () => {
  const existing = { ID: "b1", Title: "Sale", StartDate: "2026-01-01T00:00:00.000Z", Audience: "jee", NewTab: "true", Image: "https://x/y.png" };
  const patch = RESOURCES.banners.parse({ active: false }, existing, {}, { partial: true });
  assert.equal(patch.Active, "false");
  assert.equal(patch.StartDate, "2026-01-01T00:00:00.000Z");
  assert.equal(patch.Audience, "jee");
  assert.equal(patch.NewTab, "true");
  assert.equal(patch.Image, "https://x/y.png");
});

test("notifications: students get the public shape only; admins also get targeting", () => {
  const row = { ID: "n1", Title: "Hi", Audience: "batch", BatchId: "bat_1", Status: "sent", CreatedAt: "2026-01-01T00:00:00.000Z" };
  const student = RESOURCES.notifications.serialize(row, true);
  assert.equal(student.title, "Hi");
  assert.equal(student.audience, undefined);
  const admin = RESOURCES.notifications.serialize(row, { isAdmin: true });
  assert.equal(admin.audience, "batch");
  assert.equal(admin.batchId, "bat_1");
  assert.equal(admin.status, "sent");
});

test("questions: admin serialiser exposes the answer, student-safe shape does not", () => {
  const row = { ID: "q1", TestId: "t1", Number: "2", Type: "multiple", Text: "Pick two", Options: JSON.stringify(["A", "B", "C"]), Answer: JSON.stringify(["A", "C"]), Marks: "4", NegativeMarks: "-1" };
  const admin = adminQuestion(row);
  assert.deepEqual(admin.answer, ["A", "C"]);
  assert.deepEqual(admin.options, ["A", "B", "C"]);
  assert.equal(admin.negativeMarks, -1);
  assert.deepEqual(RESOURCES.questions.serialize(row).answer, ["A", "C"], "the content API uses the admin serialiser for question rows");
});

test("tests: admins see the access code, students never do", () => {
  const row = { ID: "t1", "Test Name": "Mock", Status: "published", "Access Code": "SECRET", Duration: "60", "Max Marks": "100" };
  const admin = adminTest(row);
  assert.equal(admin.accessCode, "SECRET");
  const student = publicTest(row);
  assert.equal(student.accessCode, undefined);
  assert.equal(student.requiresCode, true);
  const viaResource = RESOURCES.tests.serialize(row, { isAdmin: false });
  assert.equal(viaResource.accessCode, undefined);
  const viaResourceAdmin = RESOURCES.tests.serialize(row, { isAdmin: true });
  assert.equal(viaResourceAdmin.accessCode, "SECRET");
});

test("batch visibility: drafts are admin-only, secret batches need enrolment, public ones do not", () => {
  const access = { isAdmin: false, enrolled: id => id === "bat_1" };
  assert.equal(studentCanSeeBatch({ ID: "bat_1", Status: "published", AccessType: "secret" }, access), true);
  assert.equal(studentCanSeeBatch({ ID: "bat_2", Status: "published", AccessType: "secret" }, access), false);
  assert.equal(studentCanSeeBatch({ ID: "bat_3", Status: "published", AccessType: "public" }, access), true);
  assert.equal(studentCanSeeBatch({ ID: "bat_4", Status: "draft", AccessType: "public" }, access), false);
  assert.equal(studentCanSeeBatch({ ID: "bat_4", Status: "draft" }, { isAdmin: true }), true);
});

test("audience + window targeting behave as documented", () => {
  const access = { profile: { exam: "NEET", level: "Class 12" } };
  assert.equal(matchesAudience("neet", access, "", ""), true);
  assert.equal(matchesAudience("jee", access, "", ""), false);
  assert.equal(matchesAudience("class12", access, "", ""), true);
  assert.equal(matchesAudience("all", access, "JEE", ""), false, "an explicit JEE banner must not show to NEET students");
  const now = Date.parse("2026-06-15T00:00:00Z");
  assert.equal(inWindow("2026-06-01T00:00:00Z", "2026-06-30T00:00:00Z", now), true);
  assert.equal(inWindow("2026-06-16T00:00:00Z", "", now), false);
  assert.equal(inWindow("", "", now), true);
});

test("attempts: ranks are null (not fabricated) when the sheet holds no rank", () => {
  const a = publicAttempt({ ID: "a1", TestId: "t1", Score: "80", MaxMarks: "100", Rank: "", Percentile: "" });
  assert.equal(a.rank, null);
  assert.equal(a.percentile, null);
  assert.equal(a.percentage, 0, "percentage is the stored value, never recomputed client-side");
});
