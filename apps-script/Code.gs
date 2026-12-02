const SHEET_ID = "1-h-wDrEhhmH1vi_BXsfvEgWkW6K4uhwzMNOuipm3UZE";
const PROP_SA = "GOOGLE_SERVICE_ACCOUNT_JSON";
const PROP_FIREBASE_KEY = "FIREBASE_API_KEY";

function doGet(e) {
  const p = (e && e.parameter) || {};
  const callback = String(p.callback || "");
  let output;
  try {
    if (!p.idToken) throw new Error("Sign in required");
    verifyFirebaseToken_(p.idToken);
    if (p.action === "tabs") {
      output = { ok: true, tabs: getSheetsApi_().spreadsheets.get({
        spreadsheetId: SHEET_ID, fields: "sheets.properties.title"
      }).data.sheets.map(s => s.properties.title) };
    } else {
      const tab = String(p.tab || "");
      if (!tab || tab.length > 80 || /[\[\]*?]/.test(tab)) throw new Error("Invalid sheet tab");
      const range = "'" + tab.replace(/'/g, "''") + "'!A:Z";
      const values = getSheetsApi_().spreadsheets.values.get({
        spreadsheetId: SHEET_ID, range
      }).data.values || [];
      output = { ok: true, tab, values, rowCount: values.length };
    }
  } catch (err) {
    output = { ok: false, error: err.message || "Request failed" };
  }
  const json = JSON.stringify(output).replace(/</g, "\\u003c");
  if (callback && /^[A-Za-z_$][\w.$]*$/.test(callback)) {
    return ContentService.createTextOutput(callback + "(" + json + ");")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function verifyFirebaseToken_(idToken) {
  const apiKey = PropertiesService.getScriptProperties().getProperty(PROP_FIREBASE_KEY);
  if (!apiKey) throw new Error("Set FIREBASE_API_KEY in Apps Script properties");
  const response = UrlFetchApp.fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(apiKey),
    { method: "post", contentType: "application/json", payload: JSON.stringify({ idToken }), muteHttpExceptions: true }
  );
  const body = JSON.parse(response.getContentText() || "{}");
  if (response.getResponseCode() !== 200 || !body.users || !body.users.length) {
    throw new Error("Session expired. Please sign in again.");
  }
}

function getSheetsApi_() {
  const raw = PropertiesService.getScriptProperties().getProperty(PROP_SA);
  if (!raw) throw new Error("Set GOOGLE_SERVICE_ACCOUNT_JSON in Apps Script properties");
  const account = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const enc = value => Utilities.base64EncodeWebSafe(value).replace(/=+$/g, "");
  const header = enc(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = enc(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3500,
    iat: now
  }));
  const unsigned = header + "." + claim;
  const signature = Utilities.computeRsaSha256Signature(unsigned, account.private_key);
  const assertion = unsigned + "." + Utilities.base64EncodeWebSafe(signature).replace(/=+$/g, "");
  const tokenResponse = UrlFetchApp.fetch("https://oauth2.googleapis.com/token", {
    method: "post",
    payload: { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion },
    muteHttpExceptions: true
  });
  const tokenData = JSON.parse(tokenResponse.getContentText() || "{}");
  if (!tokenData.access_token) throw new Error("Google service account authentication failed");
  const token = tokenData.access_token;
  return {
    spreadsheets: {
      get: options => sheetsRequest_(token, "spreadsheets/" + encodeURIComponent(options.spreadsheetId) + "?fields=" + encodeURIComponent(options.fields)),
      values: {
        get: options => sheetsRequest_(token, "spreadsheets/" + encodeURIComponent(options.spreadsheetId) + "/values/" + encodeURIComponent(options.range))
      }
    }
  };
}

function sheetsRequest_(token, path) {
  const response = UrlFetchApp.fetch("https://sheets.googleapis.com/v4/" + path, {
    headers: { Authorization: "Bearer " + token },
    muteHttpExceptions: true
  });
  const data = JSON.parse(response.getContentText() || "{}");
  if (response.getResponseCode() !== 200) {
    console.error("Sheets API error: " + response.getContentText());
    throw new Error("Could not read Google Sheet. Check Sheets API and service-account sharing.");
  }
  return { data };
}

/** Run once from Apps Script editor to verify Script Properties and Sheet access. */
function testConnection() {
  const result = getSheetsApi_().spreadsheets.get({
    spreadsheetId: SHEET_ID, fields: "sheets.properties.title"
  });
  Logger.log(result.data.sheets.map(s => s.properties.title).join(", "));
}
