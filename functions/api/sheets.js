const SHEET_ID = "1-h-wDrEhhmH1vi_BXsfvEgWwW6K4uhwzMNOuipm3UZE";
const DEFAULT_FIREBASE_API_KEY = "AIzaSyBoeM_QXo4wdcDHN3oTUminCtJF4AFbtk4";

function b64url(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function pemBytes(pem) {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const raw = atob(body);
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
async function googleAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3500
  }));
  const unsigned = header + "." + claim;
  const key = await crypto.subtle.importKey("pkcs8", pemBytes(serviceAccount.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + b64url(new Uint8Array(signature));
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error("Google service-account authentication failed. Check SHEET_JSON.");
  return data.access_token;
}
async function verifyFirebase(idToken, apiKey) {
  const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(apiKey), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken })
  });
  const data = await response.json();
  if (!response.ok || !data.users?.length) throw new Error("Sign in required. Please sign in again.");
  return data.users[0];
}
async function sheetsFetch(token, path) {
  const response = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" + encodeURIComponent(SHEET_ID) + "/" + path, {
    headers: { authorization: "Bearer " + token }
  });
  const data = await response.json();
  if (!response.ok) {
    console.error("Google Sheets API response", data);
    throw new Error("Google Sheets read failed. Check that Sheets API is enabled and the spreadsheet is shared with the service-account email as Viewer.");
  }
  return data;
}
export async function onRequestGet({ request, env }) {
  const cors = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  try {
    const auth = request.headers.get("authorization") || "";
    const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!idToken) return Response.json({ ok: false, error: "Sign in required" }, { status: 401, headers: cors });
    const firebaseUser = await verifyFirebase(idToken, env.FIREBASE_API_KEY || DEFAULT_FIREBASE_API_KEY);
    if (!env.SHEET_JSON) throw new Error("Cloudflare secret SHEET_JSON is missing. Add the complete service-account JSON in Pages → Settings → Variables and secrets.");
    let serviceAccount;
    try { serviceAccount = JSON.parse(env.SHEET_JSON); }
    catch { throw new Error("SHEET_JSON is not valid JSON. Paste the complete service-account JSON file contents."); }
    if (!serviceAccount.client_email || !serviceAccount.private_key) throw new Error("SHEET_JSON must contain client_email and private_key.");
    const googleToken = await googleAccessToken(serviceAccount);
    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    if (action === "tabs") {
      const data = await sheetsFetch(googleToken, "?fields=sheets.properties.title");
      return Response.json({ ok: true, tabs: (data.sheets || []).map(s => s.properties.title) }, { headers: cors });
    }
    const tab = url.searchParams.get("tab") || "";
    if (!tab || tab.length > 80 || /[\[\]*?]/.test(tab)) throw new Error("Invalid sheet tab");
    const range = "'" + tab.replace(/'/g, "''") + "'!A:Z";
    const data = await sheetsFetch(googleToken, "values/" + encodeURIComponent(range));
    return Response.json({ ok: true, tab, values: data.values || [], rowCount: (data.values || []).length, user: { email: firebaseUser.email } }, { headers: cors });
  } catch (error) {
    return Response.json({ ok: false, error: error.message || "Request failed" }, { status: 500, headers: cors });
  }
}
