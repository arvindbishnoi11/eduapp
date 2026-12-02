import { withApi } from "../../_lib/context.js";
import { configurationStatus, getConfig } from "../../_lib/env.js";
import { googleAccessToken, createSheetsClient } from "../../_lib/sheets.js";
import { youtubeConfigured } from "../../_lib/youtube.js";
import { forbidden } from "../../_lib/http.js";
import { TAB_NAMES } from "../../_lib/sheetmap.js";

/**
 * GET /api/admin/diagnostics
 * Live connectivity checks for every external dependency. Reports booleans,
 * latency and safe identifiers only — never secret material.
 */
export const onRequestGet = (request, env) =>
  withApi(request, env, { methods: ["GET"], limit: { limit: 20, window: 60_000 } }, async (ctx) => {
    const { repo, principal } = ctx;
    // Diagnostics expose spreadsheet/config state → administrators only (any permission).
    if (!principal.isAdmin) throw forbidden("Administrator access required.", "FORBIDDEN");
    const cfg = getConfig(env);
    const checks = {};
    const started = Date.now();

    // 1. Firebase (already proven by reaching this handler — the token was verified).
    checks.firebase = {
      ok: true,
      detail: `ID token verified for ${principal.email}`,
      project: "easygame-de150",
      apiKeyConfigured: configurationStatus(cfg).firebaseApiKey
    };

    // 2. Google Sheets connectivity.
    try {
      const t0 = Date.now();
      const token = await googleAccessToken(cfg.sheetJson);
      const client = createSheetsClient(token, cfg.sheetId);
      const meta = await client.meta("properties.title,sheets.properties(title)");
      checks.googleSheets = {
        ok: true,
        latencyMs: Date.now() - t0,
        spreadsheetId: cfg.sheetId,
        spreadsheetTitle: meta.properties?.title || "",
        tabCount: (meta.sheets || []).length,
        tabs: (meta.sheets || []).map(s => s.properties.title),
        missingTabs: TAB_NAMES.filter(t => !(meta.sheets || []).some(s => s.properties.title === t))
      };
    } catch (e) {
      checks.googleSheets = { ok: false, error: e.message, hint: "Fix SHEET_JSON (Cloudflare Pages → Settings → Variables and secrets) and share the spreadsheet with the service-account email as Editor." };
    }

    // 3. Cloudflare Pages Function runtime.
    checks.cloudflareFunction = {
      ok: true,
      detail: "This response was produced by a Pages Function.",
      region: request.cf?.colo || "unknown"
    };

    // 4. YouTube Data API.
    checks.youtubeApi = youtubeConfigured(cfg)
      ? { ok: true, detail: "YOUTUBE_API_KEY is configured. Quota is consumed only when an import runs." }
      : { ok: false, detail: "YOUTUBE_API_KEY secret is not set. YouTube import will refuse to run until it is added.", hint: "Cloudflare Pages → Settings → Variables and secrets → add YOUTUBE_API_KEY (encrypted), then redeploy." };

    // 5. Firestore — not used by this deployment; reported honestly.
    checks.firestore = {
      ok: false,
      optional: true,
      detail: "Realtime user state is stored in Google Sheets through the existing SHEET_JSON credential. Firestore is not configured in this deployment.",
      hint: "To move realtime data to Firestore you need a Firebase Admin service account (FIREBASE_SERVICE_ACCOUNT_JSON) plus security rules. The repository layer is provider-agnostic so this can be added without touching features."
    };

    // 6. Schema health.
    try {
      const plan = await repo.ensureSchema({ force: true });
      checks.schema = {
        ok: true,
        createdTabs: plan.addTabs.map(t => t.title),
        addedColumns: plan.addColumns.map(c => ({ tab: c.title, columns: c.missing })),
        message: plan.addTabs.length || plan.addColumns.length
          ? "Missing tabs/columns were created automatically. Existing rows were left untouched."
          : "All required tabs and columns are present."
      };
    } catch (e) {
      checks.schema = { ok: false, error: e.message };
    }

    // 7. Recent application errors from the audit log.
    const logs = (await repo.all("AuditLogs")).filter(l => /failed|rejected/.test(String(l.Action)));
    checks.recentErrors = {
      ok: logs.length === 0,
      count: logs.length,
      items: logs.sort((a, b) => String(b.At).localeCompare(String(a.At))).slice(0, 15).map(l => ({
        at: l.At, action: l.Action, detail: String(l.Detail || "").slice(0, 200), actor: l.ActorEmail
      }))
    };

    const ok = checks.googleSheets.ok && checks.schema.ok;
    return {
      ok,
      checkedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      configuration: configurationStatus(cfg),
      checks,
      summary: ok
        ? "All required dependencies are reachable."
        : "One or more dependencies need attention — see the failing check below."
    };
  });
