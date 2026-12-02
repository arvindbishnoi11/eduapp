import test from "node:test";
import assert from "node:assert/strict";
import {
  TABS, TAB_NAMES, schemaPlan, rowsToObjects, objectToRow, pick, pickNumber, pickBool,
  normKey, columnLetter, rowRange, isValidTabName
} from "../functions/_lib/sheetmap.js";

test("every tab has a stable ID column and unique headers", () => {
  const legacy = new Set(["Tests", "Results"]);
  for (const [name, headers] of Object.entries(TABS)) {
    assert.ok(headers.some(h => normKey(h) === "id"), `${name} must have an ID column`);
    if (!legacy.has(name)) assert.equal(headers[0], "ID", `${name} must start with ID`);
    assert.equal(new Set(headers.map(normKey)).size, headers.length, `${name} has duplicate headers`);
    assert.ok(headers.length <= 52, `${name} must fit in the A:AZ read range`);
    assert.ok(headers.every(h => typeof h === "string" && h.length > 0));
  }
  assert.ok(TAB_NAMES.length >= 20);
});

test("legacy Tests and Results tabs keep their original headers first", () => {
  assert.deepEqual(TABS.Tests.slice(0, 7), ["Test Name", "Subject", "Start DateTime", "End DateTime", "Duration", "Status", "Description"]);
  assert.deepEqual(TABS.Results.slice(0, 7), ["Email", "Test Name", "Date", "Score", "Total Marks", "Percentage", "Rank"]);
});

test("schema plan creates missing tabs and only appends missing columns", () => {
  const plan = schemaPlan(["Tests", "Settings", "Sheet1"], {
    Tests: ["Test Name", "Subject", "Start DateTime", "End DateTime", "Duration", "Status", "Description"],
    Settings: ["Key", "Value"]
  });
  assert.ok(plan.addTabs.some(t => t.title === "Students"));
  assert.ok(plan.addTabs.some(t => t.title === "Batches"));
  assert.ok(!plan.addTabs.some(t => t.title === "Tests"), "existing tabs are never recreated");

  const tests = plan.addColumns.find(c => c.title === "Tests");
  assert.ok(tests, "missing columns are appended to existing tabs");
  assert.equal(tests.missing[0], "ID");
  assert.equal(tests.offset, 7, "appended after the existing header columns");
  assert.ok(!tests.missing.includes("Test Name"), "existing columns are untouched");

  const settings = plan.addColumns.find(c => c.title === "Settings");
  assert.deepEqual(settings.missing, ["ID", "UpdatedAt"], "ID is appended so settings rows get a stable key");
});

test("a fully up-to-date spreadsheet produces an empty plan", () => {
  const existingTabs = TAB_NAMES;
  const headers = Object.fromEntries(TAB_NAMES.map(t => [t, TABS[t]]));
  const plan = schemaPlan(existingTabs, headers);
  assert.deepEqual(plan.addTabs, []);
  assert.deepEqual(plan.addColumns, []);
});

test("rows map to objects by header name regardless of column order", () => {
  const values = [
    ["Test Name", "Subject", "ID", "Max Marks"],
    ["Kinematics", "Physics", "t_1", "100"],
    ["", "", "", ""]
  ];
  const rows = rowsToObjects(values);
  assert.equal(rows.length, 1, "blank rows are skipped");
  assert.equal(rows[0]["Test Name"], "Kinematics");
  assert.equal(rows[0].ID, "t_1");
  assert.equal(rows[0].__row, 2, "the sheet row number is retained for updates");
  assert.deepEqual(rowsToObjects([]), []);
  assert.deepEqual(rowsToObjects([["A"]]), []);
});

test("objects serialise back to rows using the canonical headers", () => {
  const headers = TABS.Batches;
  const row = objectToRow({ ID: "b1", Name: "JEE 2027", AccessType: "secret", Meta: { a: 1 } }, headers);
  assert.equal(row[0], "b1");
  assert.equal(row[headers.indexOf("Name")], "JEE 2027");
  assert.equal(row[headers.indexOf("AccessType")], "secret");
  assert.equal(row[headers.indexOf("Teacher")], "", "missing fields are blank, never undefined");
  assert.equal(row.length, headers.length);
});

test("pick resolves headers case- and space-insensitively with aliases", () => {
  const row = { "Test Name": "Mocks", Subject: "Physics", "Max  Marks": "120" };
  assert.equal(pick(row, "testname"), "Mocks");
  assert.equal(pick(row, "Title", "Name", "Test Name"), "Mocks");
  assert.equal(pick(row, "nope"), "");
  assert.equal(pickNumber(row, "maxmarks"), 120);
  assert.equal(pickNumber(row, "nothing"), 0);
  assert.equal(pickBool({ Active: "true" }, "active"), true);
  assert.equal(pickBool({ Active: "no" }, "active"), false);
});

test("A1 notation helpers", () => {
  assert.equal(columnLetter(0), "A");
  assert.equal(columnLetter(25), "Z");
  assert.equal(columnLetter(26), "AA");
  assert.equal(rowRange("My Tab", 5, 3), "'My Tab'!A5:C5");
  assert.equal(rowRange("It's", 1, 2), "'It''s'!A1:B1");
  assert.equal(isValidTabName("Students"), true);
  assert.equal(isValidTabName("Bad[Tab]"), false);
  assert.equal(isValidTabName(""), false);
});
