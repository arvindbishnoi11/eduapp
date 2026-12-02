const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { google } = require("googleapis");

initializeApp();

const serviceAccountJson = defineSecret("GOOGLE_SERVICE_ACCOUNT_JSON");
const SPREADSHEET_ID = "1-h-wDrEhhmH1vi_BXsfvEgWkW6K4uhwzMNOuipm3UZE";
const ALLOWED_ORIGINS = new Set([
  "https://easygame.pages.dev",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);

exports.getSheetData = onRequest(
  { region: "asia-south1", secrets: [serviceAccountJson], cors: false },
  async (req, res) => {
    const origin = req.get("origin") || "";
    if (ALLOWED_ORIGINS.has(origin)) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Vary", "Origin");
    }
    res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.set("Access-Control-Allow-Methods", "GET, OPTIONS");
    if (req.method === "OPTIONS") return res.status(204).send("");
    if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
    if (origin && !ALLOWED_ORIGINS.has(origin)) return res.status(403).json({ error: "Origin not allowed" });

    try {
      const authorization = req.get("authorization") || "";
      const match = authorization.match(/^Bearer (.+)$/i);
      if (!match) return res.status(401).json({ error: "Sign-in required" });
      const decoded = await getAuth().verifyIdToken(match[1]);
      if (!decoded.uid) return res.status(401).json({ error: "Invalid sign-in token" });

      const tab = String(req.query.tab || "").trim();
      if (!/^[\p{L}\p{N}_ -]{1,80}$/u.test(tab)) {
        return res.status(400).json({ error: "Provide a valid sheet tab name using ?tab=TabName" });
      }

      const credentials = JSON.parse(serviceAccountJson.value());
      const auth = new google.auth.GoogleAuth({
        credentials,
        scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"]
      });
      const sheets = google.sheets({ version: "v4", auth });
      const result = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: "'" + tab.replace(/'/g, "''") + "'!A:Z"
      });
      return res.status(200).json({
        tab,
        values: result.data.values || [],
        rowCount: (result.data.values || []).length
      });
    } catch (error) {
      console.error("getSheetData failed:", error.message);
      if (error.code === "auth/id-token-expired" || error.code === "auth/argument-error") {
        return res.status(401).json({ error: "Please sign in again" });
      }
      return res.status(500).json({ error: "Unable to load sheet data. Check server credentials and sharing permissions." });
    }
  }
);
