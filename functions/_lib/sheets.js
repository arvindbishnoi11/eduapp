/**
 * Google Sheets API client (service-account JWT → access token → REST).
 * Extracted from the original functions/api/sheets.js so every route can share it.
 */
import { b64url, pemBytes } from "./encoding.js";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API_BASE = "https://sheets.googleapis.com/v4/spreadsheets/";
export const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";

export class SheetsApiError extends Error {
  constructor(status, message, reason, hint) {
    super(message);
    this.name = "SheetsApiError";
    this.status = status;
    this.reason = reason;
    this.hint = hint;
  }
}

let cachedToken = null; // { token, expiresAt }
let tokenPromise = null;

/** Mint (and cache) a Google OAuth access token from the service-account JSON. */
export async function googleAccessToken(serviceAccountJson) {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;
  if (tokenPromise) return tokenPromise;
  tokenPromise = mintGoogleAccessToken(serviceAccountJson);
  try { return await tokenPromise; }
  finally { tokenPromise = null; }
}

async function mintGoogleAccessToken(serviceAccountJson) {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;
  if (typeof serviceAccountJson !== "string" || !serviceAccountJson.trim()) {
    throw new Error("SHEET_JSON is not set in Cloudflare Pages Production secrets. Add the complete Google service-account JSON, then redeploy.");
  }
  let account;
  try { account = JSON.parse(serviceAccountJson); }
  catch { throw new Error("SHEET_JSON is not valid JSON. Replace it with the complete, original service-account JSON file contents."); }
  if (!account.client_email || !account.private_key) {
    throw new Error("SHEET_JSON is missing client_email or private_key. Use the complete service-account JSON key.");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: account.client_email,
    scope: SHEETS_SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3500
  }));
  const unsigned = `${header}.${claim}`;
  let key;
  try {
    key = await crypto.subtle.importKey("pkcs8", pemBytes(account.private_key),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch (e) {
    throw new Error(`Could not read the service-account private key in SHEET_JSON. Re-download a new JSON key from Google Cloud and replace the Cloudflare secret. (${e.message})`);
  }
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = `${unsigned}.${b64url(new Uint8Array(signature))}`;
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  const data = await readJson(response);
  if (!response.ok || !data.access_token) {
    const reason = data.error_description || data.error || "Unknown OAuth error";
    throw new Error(`Google authentication failed (${response.status}): ${reason}. Check that SHEET_JSON is the complete, active service-account JSON and its private key has not been deleted.`);
  }
  cachedToken = { token: data.access_token, expiresAt: Date.now() + Math.max(60, (data.expires_in || 3600) - 120) * 1000 };
  return cachedToken.token;
}

async function readJson(response) {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) : {}; }
  catch {
    // Google may return an HTML error/redirect page; do not expose its scripts.
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("text/html") || raw.trimStart().toLowerCase().startsWith("<!doctype html") || raw.trimStart().toLowerCase().startsWith("<html")) {
      return { error: { message: "Google returned an HTML page instead of a Sheets API JSON response. Check the spreadsheet ID and API endpoint." } };
    }
    return { error: { message: "Google Sheets returned an unreadable response." } };
  }
}

function hintFor(status) {
  if (status === 403) return "Open Google Cloud Console for the project that owns this service account, enable the Google Sheets API, then confirm this exact service-account email has Editor access to the spreadsheet.";
  if (status === 404) return "The spreadsheet ID may be wrong, or the service account cannot see this spreadsheet. Confirm the URL ID and share the file with the exact client_email in SHEET_JSON.";
  if (status === 400) return "The requested tab or range is invalid. Check the tab name and avoid unsupported characters.";
  if (status === 429) return "Google Sheets API quota was reached. Wait briefly and retry; check quota limits in Google Cloud Console.";
  return "Check the spreadsheet ID and service-account access.";
}

async function request(token, sheetId, path, { method = "GET", body } = {}) {
  // Preserve an existing leading slash; otherwise /values paths become //values.
  const suffix = path.startsWith("?") || path.startsWith(":")
    ? path
    : (path.startsWith("/") ? path : "/" + path);
  const url = API_BASE + encodeURIComponent(sheetId) + suffix;
  const response = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await readJson(response);
  if (!response.ok) {
    const apiMessage = data.error?.message || data.error?.status || data.raw || "No error details returned";
    const reasons = (data.error?.details || []).map(d => d.reason || d.metadata?.reason).filter(Boolean);
    const reason = reasons[0] || data.error?.status || "UNKNOWN";
    throw new SheetsApiError(response.status,
      `Google Sheets API error HTTP ${response.status}${reasons.length ? ` [${[...new Set(reasons)].join(", ")}]` : ""}: ${apiMessage}. ${hintFor(response.status)}`,
      reason, hintFor(response.status));
  }
  return data;
}

/** Thin client bound to one spreadsheet. */
export function createSheetsClient(token, sheetId) {
  return {
    async meta(fields = "sheets.properties(title,sheetId,gridProperties)") {
      return request(token, sheetId, `?fields=${encodeURIComponent(fields)}`);
    },
    async values(range) {
      const data = await request(token, sheetId, `/values/${encodeURIComponent(range)}`);
      return data.values || [];
    },
    /**
     * Read many ranges in a single HTTP request. Dashboards need a dozen tabs;
     * one batchGet is dramatically faster than a dozen round-trips.
     */
    async batchGet(ranges) {
      if (!ranges.length) return { valueRanges: [] };
      const params = new URLSearchParams();
      for (const range of ranges) params.append("ranges", range);
      params.set("majorDimension", "ROWS");
      return request(token, sheetId, `values:batchGet?${params.toString()}`);
    },
    async append(tab, rows) {
      if (!rows.length) return { updates: {} };
      // values.append accepts valueInputOption and insertDataOption as URL
      // query parameters. The JSON body schema contains only the row values.
      const range = encodeURIComponent(`'${String(tab).replace(/'/g, "''")}'!A1`);
      return request(token, sheetId,
        `/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        { method: "POST", body: { values: rows } });
    },
    async batchUpdate(data) {
      return request(token, sheetId, ":batchUpdate", { method: "POST", body: data });
    },
    async valuesBatchUpdate(valueInputOption, data) {
      return request(token, sheetId, "values:batchUpdate", { method: "POST", body: { valueInputOption, data } });
    },
    async deleteRows(tab, rowIndexes) {
      const sheetIdNum = await this.sheetIdFor(tab);
      const requests = [...rowIndexes].sort((a, b) => b - a).map(r => ({
        deleteDimension: { range: { sheetId: sheetIdNum, dimension: "ROWS", startIndex: r - 1, endIndex: r } }
      }));
      if (!requests.length) return {};
      return this.batchUpdate({ requests });
    },
    async sheetIdFor(tab) {
      const meta = await this.meta("sheets.properties(title,sheetId)");
      const found = (meta.sheets || []).find(s => s.properties.title === tab);
      return found ? found.properties.sheetId : null;
    }
  };
}
