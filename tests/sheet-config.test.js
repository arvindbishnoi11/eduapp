import test from "node:test";
import assert from "node:assert/strict";
import { SHEET_ID, getConfig } from "../functions/_lib/env.js";

const USER_SPREADSHEET_ID = "1tNqp66KgAnnhCRceOPkZubl1C-pMK_olzJkBlKGEnE4";

test("uses the spreadsheet ID supplied for EasyGame", () => {
  assert.equal(SHEET_ID, USER_SPREADSHEET_ID);
  assert.equal(getConfig({}).sheetId, USER_SPREADSHEET_ID);
});

test("allows an explicit Cloudflare SHEET_ID override", () => {
  assert.equal(getConfig({ SHEET_ID: "override-sheet-id" }).sheetId, "override-sheet-id");
});
