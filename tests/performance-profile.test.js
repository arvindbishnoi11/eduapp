import test from "node:test";
import assert from "node:assert/strict";
import { Repo } from "../functions/_lib/repo.js";
import { studentProfile } from "../functions/_lib/context.js";

test("concurrent cold-start schema checks share one Google Sheets metadata request", async () => {
  let metaCalls = 0;
  const client = {
    async meta() {
      metaCalls++;
      await new Promise(resolve => setTimeout(resolve, 5));
      return { sheets: [] };
    },
    async batchUpdate() {},
    async valuesBatchUpdate() {},
    async values() { return []; }
  };
  const repo = new Repo(client, `schema-lock-${Date.now()}-${Math.random()}`);
  await Promise.all([repo.ensureSchema(), repo.ensureSchema(), repo.ensureSchema()]);
  assert.equal(metaCalls, 1);
});

test("concurrent reads of the same tab share one Google Sheets request", async () => {
  let reads = 0;
  const client = {
    async values() {
      reads++;
      await new Promise(resolve => setTimeout(resolve, 5));
      return [["ID", "Name"], ["stu_1", "Aarav"]];
    }
  };
  const repo = new Repo(client, `read-lock-${Date.now()}-${Math.random()}`);
  const [a, b, c] = await Promise.all([repo.all("Students"), repo.all("Students"), repo.all("Students")]);
  assert.equal(reads, 1);
  assert.equal(a[0].Name, "Aarav");
  assert.strictEqual(a, b);
  assert.strictEqual(b, c);
});

test("a complete saved profile is onboarded even when a legacy flag is stale", () => {
  const profile = studentProfile(
    { Name: "Aarav", Exam: "JEE", Class: "Class 12", Onboarded: "false" },
    { uid: "u1", email: "aarav@example.com", displayName: "Aarav", role: "student", isAdmin: false, superAdmin: false, permissions: [] }
  );
  assert.equal(profile.onboarded, true);
  assert.equal(profile.exam, "JEE");
  assert.equal(profile.level, "Class 12");
});

test("a profile without an exam or class remains incomplete", () => {
  const profile = studentProfile(
    { Name: "Aarav", Exam: "JEE", Class: "", Onboarded: "true" },
    { uid: "u1", email: "aarav@example.com", displayName: "Aarav", role: "student", isAdmin: false, superAdmin: false, permissions: [] }
  );
  assert.equal(profile.onboarded, false);
});
