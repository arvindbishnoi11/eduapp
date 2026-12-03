/**
 * Regression tests for the write path that the admin panel depends on.
 * Each test here maps to a bug that made admin actions silently corrupt or
 * strand the spreadsheet:
 *   1. row numbers were computed from non-empty rows (blank row → wrong row),
 *   2. a delete + update in one request wrote to a shifted row,
 *   3. one rejected tab aborted the whole first-run schema bootstrap,
 *   4. the Admins tab being unreadable took every API route down.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { Repo, invalidate } from "../functions/_lib/repo.js";
import { rowsToObjects, TABS, TAB_NAMES } from "../functions/_lib/sheetmap.js";
import { FakeSheetsClient } from "./fake-sheets.js";

let counter = 0;
function newRepo(tabs) {
  const sheetId = `sheet-${++counter}`;
  invalidate(sheetId);
  const client = new FakeSheetsClient(tabs);
  return { repo: new Repo(client, sheetId), client };
}

test("row numbers are the real sheet rows, even with blank rows in between", () => {
  const rows = rowsToObjects([
    ["ID", "Name"],
    ["a", "Alpha"],
    [],
    ["b", "Beta"]
  ]);
  assert.deepEqual(rows.map(r => [r.ID, r.__row]), [["a", 2], ["b", 4]]);
});

test("updating a record writes to its own row, not a shifted one", async () => {
  const { repo, client } = newRepo({ Batches: [["ID", "Name", "Status"], ["a", "Alpha", "draft"], [], ["b", "Beta", "draft"]] });
  await repo.put("Batches", { ID: "b", Name: "Beta renamed" });
  await repo.flush();
  const grid = client.rows("Batches");
  assert.equal(grid[1][1], "Alpha", "row 2 must be untouched");
  assert.equal(grid[3][1], "Beta renamed", "row 4 must hold the edited record");
  assert.equal(grid[3][0], "b");
});

test("deleting one record and editing another in the same request stays consistent", async () => {
  const { repo, client } = newRepo({
    Batches: [["ID", "Name"], ["a", "Alpha"], ["b", "Beta"], ["c", "Gamma"]]
  });
  await repo.put("Batches", { ID: "a", Name: "Alpha renamed" });
  await repo.remove("Batches", "b");
  await repo.flush();
  const grid = client.rows("Batches");
  const byId = Object.fromEntries(grid.slice(1).filter(r => r[0]).map(r => [r[0], r[1]]));
  assert.deepEqual(byId, { a: "Alpha renamed", c: "Gamma" });
});

test("bootstrap creates every tab even when one tab name is rejected", async () => {
  const { repo, client } = newRepo({});
  client.failAddSheet.add("Banners"); // simulate Google refusing one tab
  const plan = await repo.ensureSchema();
  assert.ok(plan.failedTabs.some(t => t.title === "Banners"));
  const created = client.order();
  for (const tab of TAB_NAMES.filter(name => name !== "Banners")) {
    assert.ok(created.includes(tab), `${tab} should have been created`);
  }
  // The good tabs must still have their header rows written.
  assert.deepEqual(client.headers("Students"), TABS.Students);
});

test("a second bootstrap run is a no-op and never duplicates tabs", async () => {
  const { repo, client } = newRepo({});
  await repo.ensureSchema();
  const firstCount = client.order().length;
  invalidate(`sheet-${counter}`, "Batches");
  await repo.put("Batches", { Name: "First batch" });
  await repo.flush();
  assert.equal(client.order().length, firstCount);
  assert.equal(client.rows("Batches").length, 2);
});

test("writes follow the existing header order of a legacy tab", async () => {
  const { repo, client } = newRepo({
    Tests: [["Test Name", "Subject", "Status"], ["Old test", "Physics", "published"]]
  });
  const saved = await repo.put("Tests", { "Test Name": "New test", Subject: "Maths", Status: "draft" });
  await repo.flush();
  const grid = client.rows("Tests");
  const header = grid[0];
  assert.equal(header[0], "Test Name", "legacy first column preserved");
  const row = grid[2];
  assert.equal(grid[1][0], "Old test", "the existing record keeps its row");
  assert.equal(row[header.indexOf("Test Name")], "New test");
  assert.equal(row[header.indexOf("Subject")], "Maths");
  assert.equal(row[header.indexOf("ID")], saved.ID, "the new ID column is populated");
});

test("many appends in one request are flushed in a single batch per tab", async () => {
  const { repo, client } = newRepo({ Questions: [["ID", "Text"]] });
  for (let i = 0; i < 5; i++) await repo.put("Questions", { Text: `Q${i}` });
  await repo.flush();
  const appends = client.calls.filter(call => call[0] === "append");
  assert.equal(appends.length, 1, "five inserts share one append call");
  assert.equal(client.rows("Questions").length, 6);
});
