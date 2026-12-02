const SHEET_ID = "1-h-wDrEhhmH1vi_BXsfvEgWkW6K4uhwzMNOuipm3UZE";
const DEFAULT_FIREBASE_API_KEY = "AIzaSyBoeM_QXo4wdcDHN3oTUminCtJF4AFbtk4";

function b64url(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function pemBytes(pem) {
  const body = String(pem || "").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  if (!body) throw new Error("SHEET_JSON private_key is empty. Add the complete private_key from the service-account JSON.");
  try { return Uint8Array.from(atob(body), c => c.charCodeAt(0)); }
  catch { throw new Error("SHEET_JSON private_key is not valid PEM/base64. Paste the original downloaded service-account JSON without editing it."); }
}
async function readJson(response) {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) : {}; }
  catch { return { raw: raw.slice(0, 500) }; }
}
async function googleAccessToken(serviceAccount) {
  if (!serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error("SHEET_JSON must contain both client_email and private_key.");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3500
  }));
  const unsigned = header + "." + claim;
  let key;
  try {
    key = await crypto.subtle.importKey("pkcs8", pemBytes(serviceAccount.private_key),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch (e) {
    throw new Error("Could not read the service-account private key in SHEET_JSON. Re-download a new JSON key from Google Cloud and replace the Cloudflare secret. (" + e.message + ")");
  }
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + b64url(new Uint8Array(signature));
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  const data = await readJson(response);
  if (!response.ok || !data.access_token) {
    const reason = data.error_description || data.error || "Unknown OAuth error";
    throw new Error("Google authentication failed (" + response.status + "): " + reason + ". Check that SHEET_JSON is the complete, active service-account JSON and its private key has not been deleted.");
  }
  return data.access_token;
}
async function verifyFirebase(idToken, apiKey) {
  const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(apiKey), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken })
  });
  const data = await readJson(response);
  if (!response.ok || !data.users?.length) {
    const code = data.error?.message || "INVALID_ID_TOKEN";
    throw new Error("Firebase session verification failed (" + code + "). Sign out and sign in again. Confirm the Firebase project/API key configured in the app is correct.");
  }
  return data.users[0];
}

async function sheetsWrite(token, path, body) {
  const endpoint = "https://sheets.googleapis.com/v4/spreadsheets/" + encodeURIComponent(SHEET_ID) + (path.startsWith(":") ? "" : "/") + path;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await readJson(response);
  if (!response.ok) {
    const msg = data.error?.message || (data.raw ? "Google returned a non-JSON response: " + data.raw.slice(0, 180).replace(/\\s+/g, " ") : "Google Sheets write failed");
    const err = new Error("Could not create sheet tables (HTTP " + response.status + "): " + msg + ". Confirm the service account has Editor access and that the SHEET_JSON belongs to that exact account.");
    err.httpStatus = response.status; throw err;
  }
  return data;
}

async function sheetsFetch(token, path) {
  const response = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + encodeURIComponent(SHEET_ID) + "/" + path, {
    headers: { authorization: "Bearer " + token }
  });
  const data = await readJson(response);
  if (!response.ok) {
    const apiMessage = data.error?.message || data.error?.status || data.raw || "No error details returned";
    const reasons = (data.error?.details || []).map(d => d.reason || d.metadata?.reason).filter(Boolean);
    const reasonText = reasons.length ? " [" + [...new Set(reasons)].join(", ") + "]" : "";
    let fix = "Check the spreadsheet ID and service-account access.";
    if (response.status === 403) {
      fix = "Open Google Cloud Console for the project that owns this service account, enable Google Sheets API, then confirm this exact service-account email has access to this spreadsheet. Editor access is sufficient; sharing with a different email will not work.";
    } else if (response.status === 404) {
      fix = "The spreadsheet ID may be wrong, or the service account cannot see this spreadsheet. Confirm the URL ID and share the file with the exact client_email shown in your SHEET_JSON.";
    } else if (response.status === 400) {
      fix = "The requested tab/range may be invalid. Check the tab name and avoid unsupported characters.";
    } else if (response.status === 429) {
      fix = "Google Sheets API quota was reached. Wait briefly and retry; check quota limits in Google Cloud Console.";
    }
    const err = new Error("Google Sheets API error HTTP " + response.status + reasonText + ": " + apiMessage + ". " + fix);
    err.httpStatus = response.status;
    err.googleReason = reasons[0] || data.error?.status || "UNKNOWN";
    throw err;
  }
  return data;
}
export async function onRequestGet({ request, env }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
  let stage = "request";
  try {
    const auth = request.headers.get("authorization") || "";
    const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!idToken) return Response.json({ ok: false, code: "AUTH_REQUIRED", error: "Sign in required. Please sign in again." }, { status: 401, headers });
    stage = "firebase";
    const firebaseUser = await verifyFirebase(idToken, env.FIREBASE_API_KEY || DEFAULT_FIREBASE_API_KEY);
    stage = "configuration";
    if (!env.SHEET_JSON) {
      const err = new Error("Cloudflare secret SHEET_JSON is missing. Add the complete service-account JSON under Pages → Settings → Variables and secrets → Production, then redeploy.");
      err.code = "SHEET_JSON_MISSING"; throw err;
    }
    let serviceAccount;
    try { serviceAccount = JSON.parse(env.SHEET_JSON); }
    catch { const err = new Error("SHEET_JSON is not valid JSON. Replace it with the complete, original service-account JSON file contents."); err.code = "SHEET_JSON_INVALID"; throw err; }
    if (!serviceAccount.client_email || !serviceAccount.private_key) {
      const err = new Error("SHEET_JSON is missing client_email or private_key. Use the complete service-account JSON key, not only the email address."); err.code = "SHEET_JSON_FIELDS_MISSING"; throw err;
    }
    stage = "google_auth";
    const googleToken = await googleAccessToken(serviceAccount);
    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    if (action === "setup") {
      stage = "sheets_setup";
      const meta = await sheetsFetch(googleToken, "?fields=sheets.properties(sheetId,title)");
      const sheetMap = new Map((meta.sheets || []).map(s => [s.properties.title, s.properties.sheetId]));
      const definitions = [
        { title: "Tests", headers: ["Test Name", "Subject", "Start DateTime", "End DateTime", "Duration", "Status", "Description"] },
        { title: "Results", headers: ["Email", "Test Name", "Date", "Score", "Total Marks", "Percentage", "Rank"] }
      ];
      const missing = definitions.filter(d => !sheetMap.has(d.title));
      if (missing.length) {
        await sheetsWrite(googleToken, ":batchUpdate", {
          requests: missing.map(d => ({ addSheet: { properties: { title: d.title } } }))
        });
      }
      const needsHeaders = [];
      for (const d of definitions) {
        const headerCheck = await sheetsFetch(googleToken, "values/" + encodeURIComponent("'" + d.title + "'!A1:Z1"));
        if (!headerCheck.values?.[0]?.some(v => String(v).trim())) needsHeaders.push(d);
      }
      if (needsHeaders.length) {
        await sheetsWrite(googleToken, "values:batchUpdate", {
          valueInputOption: "RAW",
          data: needsHeaders.map(d => ({
            range: "'" + d.title + "'!A1:" + String.fromCharCode(64 + d.headers.length) + "1",
            values: [d.headers]
          }))
        });
      }
      const updated = await sheetsFetch(googleToken, "?fields=sheets.properties.title");
      return Response.json({
        ok: true, created: missing.map(d => d.title),
        headersAdded: needsHeaders.map(d => d.title),
        tabs: (updated.sheets || []).map(s => s.properties.title),
        message: "Missing dashboard tabs and blank header rows were created. Existing non-empty rows were left unchanged."
      }, { headers });
    }
    if (action === "diagnose") {
      stage = "diagnose";
      const meta = await sheetsFetch(googleToken, "?fields=spreadsheetId,properties.title,sheets.properties.title");
      return Response.json({
        ok: true, diagnostic: true, spreadsheetTitle: meta.properties?.title || "",
        spreadsheetId: meta.spreadsheetId || SHEET_ID, serviceAccountEmail: serviceAccount.client_email,
        tabs: (meta.sheets || []).map(s => s.properties.title),
        firebaseEmail: firebaseUser.email || null,
        message: "Firebase sign-in, service-account authentication, and Google Sheets access all succeeded."
      }, { headers });
    }
    stage = "sheets_read";
    if (action === "tabs") {
      const data = await sheetsFetch(googleToken, "?fields=sheets.properties.title");
      return Response.json({ ok: true, tabs: (data.sheets || []).map(s => s.properties.title) }, { headers });
    }
    const tab = url.searchParams.get("tab") || "";
    if (!tab || tab.length > 80 || /[\[\]*?]/.test(tab)) {
      return Response.json({ ok: false, code: "INVALID_TAB", error: "Invalid sheet tab name. Select an existing tab." }, { status: 400, headers });
    }
    const range = "'" + tab.replace(/'/g, "''") + "'!A:Z";
    const data = await sheetsFetch(googleToken, "values/" + encodeURIComponent(range));
    return Response.json({ ok: true, tab, values: data.values || [], rowCount: (data.values || []).length, user: { email: firebaseUser.email } }, { headers });
  } catch (error) {
    console.error("EasyGame Sheets API failure", { stage, message: error.message, httpStatus: error.httpStatus, googleReason: error.googleReason });
    return Response.json({
      ok: false, code: error.code || "SHEETS_REQUEST_FAILED", stage,
      httpStatus: error.httpStatus || null, googleReason: error.googleReason || null,
      error: error.message || "Request failed. Check Cloudflare Pages Function logs."
    }, { status: error.httpStatus === 429 ? 429 : error.message?.includes("Firebase session") ? 401 : 500, headers });
  }
}
