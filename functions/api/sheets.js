import { withApi } from "../_lib/context.js";
import { json, badRequest, forbidden } from "../_lib/http.js";
import { cleanText } from "../_lib/validate.js";
import { schemaPlan, TABS, rowRange } from "../_lib/sheetmap.js";

/**
 * GET /api/sheets?action=tabs|setup|diagnose|read&tab=…
 *
 * The original bridge endpoint, preserved for backward compatibility (the public
 * landing page and any external tooling may still call it). It now shares the
 * same authentication, schema and error handling as the rest of the API.
 *
 * The legacy `Tests` and `Results` tabs keep their original headers and rows —
 * new columns are appended to the right, never inserted before existing data.
 */
const LEGACY_DEFINITIONS = [
  { title: "Tests", headers: TABS.Tests.slice(0, 7) },
  { title: "Results", headers: TABS.Results.slice(0, 7) }
];

export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"] }, async (ctx) => {
    const { cfg, repo, query, principal } = ctx;
    const action = cleanText(query.get("action"), { max: 20 }).toLowerCase();

    if (action === "setup") {
      // Schema creation is a write: administrators only. Students get a read-only view.
      if (!principal.isAdmin) throw forbidden("Administrator access required.", "FORBIDDEN");
      // Only the legacy two tabs are managed here; the full schema is ensured on
      // every authenticated request by withApi().
      const meta = await repo.client.meta("sheets.properties.title");
      const existing = (meta.sheets || []).map(s => s.properties.title);
      const headers = {};
      for (const tab of existing) {
        try { headers[tab] = (await repo.client.values(rowRange(tab, 1, TABS[tab] ? TABS[tab].length : 30)))[0] || []; }
        catch { headers[tab] = []; }
      }
      const plan = schemaPlan(existing, headers);
      const legacyOnly = {
        addTabs: plan.addTabs.filter(t => LEGACY_DEFINITIONS.some(d => d.title === t.title)),
        addColumns: plan.addColumns.filter(c => LEGACY_DEFINITIONS.some(d => d.title === c.title))
      };
      if (legacyOnly.addTabs.length) {
        await repo.client.batchUpdate({ requests: legacyOnly.addTabs.map(t => ({ addSheet: { properties: { title: t.title } } })) });
      }
      const writes = [
        ...legacyOnly.addTabs.map(t => ({ range: rowRange(t.title, 1, t.headers.length), values: [t.headers] })),
        ...legacyOnly.addColumns.map(c => ({
          range: `'${c.title.replace(/'/g, "''")}'!${col(c.offset)}1:${col(c.offset + c.missing.length - 1)}1`,
          values: [c.missing]
        }))
      ];
      if (writes.length) await repo.client.valuesBatchUpdate("RAW", writes);
      const updated = await repo.client.meta("sheets.properties.title");
      return {
        created: legacyOnly.addTabs.map(t => t.title),
        headersAdded: legacyOnly.addColumns.map(c => c.title),
        tabs: (updated.sheets || []).map(s => s.properties.title),
        message: "Missing dashboard tabs and blank header rows were created. Existing non-empty rows were left unchanged."
      };
    }

    if (action === "diagnose") {
      const meta = await repo.client.meta("properties.title,sheets.properties.title");
      return {
        diagnostic: true,
        spreadsheetTitle: meta.properties?.title || "",
        spreadsheetId: cfg.sheetId,
        serviceAccountEmail: safeServiceAccountEmail(cfg),
        tabs: (meta.sheets || []).map(s => s.properties.title),
        firebaseEmail: principal.email,
        message: "Firebase sign-in, service-account authentication, and Google Sheets access all succeeded."
      };
    }

    if (action === "tabs") {
      const meta = await repo.client.meta("sheets.properties.title");
      return { tabs: (meta.sheets || []).map(s => s.properties.title) };
    }

    const tab = cleanText(query.get("tab"), { max: 80 });
    if (!tab || tab.length > 80 || /[[\]*?]/.test(tab)) {
      throw badRequest("Invalid sheet tab name. Select an existing tab.", "INVALID_TAB");
    }
    const values = await repo.client.values(`'${tab.replace(/'/g, "''")}'!A:Z`);
    return { tab, values, rowCount: values.length, user: { email: principal.email } };
  });

function safeServiceAccountEmail(cfg) {
  try { return JSON.parse(cfg.sheetJson).client_email || ""; } catch { return ""; }
}

function col(index) {
  let n = index + 1, out = "";
  while (n > 0) { const rem = (n - 1) % 26; out = String.fromCharCode(65 + rem) + out; n = Math.floor((n - 1) / 26); }
  return out;
}

export { json };
