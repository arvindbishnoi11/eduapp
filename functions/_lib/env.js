/**
 * Central configuration for the EasyGame backend.
 *
 * Nothing secret lives here. Secrets (SHEET_JSON, YOUTUBE_API_KEY,
 * FIREBASE_API_KEY) are read from the Cloudflare Pages environment at request
 * time so they are never bundled into the static frontend.
 */

/** Default spreadsheet supplied for the EasyGame deployment. Override only when intentionally targeting another sheet. */
export const SHEET_ID = "1tNqp66KgAnnhCRceOPkZubl1C-pMK_olzJkBlKGEnE4";

/** Public Firebase web config (safe to expose — it is not a credential). */
export const DEFAULT_FIREBASE_API_KEY = "AIzaSyBoeM_QXo4wdcDHN3oTUminCtJF4AFbtk4";
export const FIREBASE_PROJECT_ID = "easygame-de150";

/** Permanent, server-side Super Admin. Never granted through normal signup. */
export const SUPER_ADMIN_EMAIL = "arvindbishnoi@gmail.com";

export const APP_NAME = "EasyGame";

/**
 * Resolve runtime configuration from the Pages Function environment.
 * `env.SHEET_ID` / `env.SUPER_ADMIN_EMAIL` allow the Super Admin to override
 * defaults without a redeploy of code.
 */
export function getConfig(env = {}) {
  const sheetJson = typeof env.SHEET_JSON === "string" ? env.SHEET_JSON.trim() : "";
  let sheetJsonError = null;
  if (!sheetJson) sheetJsonError = "SHEET_JSON is not set.";
  else {
    try {
      const parsed = JSON.parse(sheetJson);
      if (!parsed.client_email || !parsed.private_key) {
        sheetJsonError = "SHEET_JSON is missing client_email or private_key.";
      }
    } catch {
      sheetJsonError = "SHEET_JSON is not valid JSON.";
    }
  }
  return {
    sheetId: String(env.SHEET_ID || SHEET_ID).trim(),
    firebaseApiKey: String(env.FIREBASE_API_KEY || DEFAULT_FIREBASE_API_KEY).trim(),
    superAdminEmail: String(env.SUPER_ADMIN_EMAIL || SUPER_ADMIN_EMAIL).trim().toLowerCase(),
    youtubeApiKey: String(env.YOUTUBE_API_KEY || "").trim(),
    sheetJson,
    sheetJsonError,
    nodeEnv: env.NODE_ENV || "production"
  };
}

/** Booleans only — never returns secret material. Used by /api/admin/diagnostics. */
export function configurationStatus(cfg) {
  return {
    sheetsSecret: !cfg.sheetJsonError,
    sheetsSecretProblem: cfg.sheetJsonError,
    youtubeApi: Boolean(cfg.youtubeApiKey),
    firebaseApiKey: Boolean(cfg.firebaseApiKey),
    sheetIdConfigured: Boolean(cfg.sheetId),
    superAdminConfigured: Boolean(cfg.superAdminEmail)
  };
}
