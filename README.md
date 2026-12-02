# EasyGame

Free-tier educational learning portal for JEE, NEET, Class 11 and Class 12.

## Architecture (no paid Firebase Functions)
- Cloudflare Pages Free: static website hosting
- Firebase Authentication: email/password accounts
- Google Apps Script: free-tier server-side bridge
- Google Sheets: read-only course/lesson data source

## Firebase
Firebase project: `easygame-de150`

In Firebase Console → Authentication → Sign-in method, enable **Email/Password**. Add your Pages domain (for example `easygame.pages.dev`) under Authentication → Settings → Authorized domains.

The Firebase web config is embedded in `src/main.js`. Firebase web config/API key is public client configuration. Never put service-account JSON in frontend code.

## Google Sheets setup

Spreadsheet ID:
`1-h-wDrEhhmH1vi_BXsfvEgWkW6K4uhwzMNOuipm3UZE`

The Google service-account JSON uploaded in the chat contained a private key. **Revoke that key and create a replacement before setup.** Never commit the JSON to this repository or expose it in browser JavaScript.

1. Open https://script.google.com/ and create a new Apps Script project.
2. Copy `apps-script/Code.gs` from this repository into the Apps Script editor and save.
3. In Apps Script → Project Settings → Script Properties, add:
   - `GOOGLE_SERVICE_ACCOUNT_JSON` = complete replacement service-account JSON on one line
   - `FIREBASE_API_KEY` = Firebase web API key for project `easygame-de150`
4. In Google Cloud Console for the service account's project, ensure **Google Sheets API** is enabled.
5. Ensure the service account email has at least Viewer access to the spreadsheet.
6. In Apps Script editor, run `testConnection` once and approve the requested permissions. It should log the spreadsheet tab names.
7. Deploy → New deployment → type **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Deploy, authorize, and copy the Web app URL ending in `/exec`.
8. Paste that URL into `SHEETS_API_URL` in `src/main.js`, replacing `PASTE_APPS_SCRIPT_WEB_APP_URL_HERE`, then commit the change.

The web app endpoint verifies Firebase ID tokens before returning sheet data. It only reads data; it does not write to the spreadsheet. JSONP is used for browser compatibility with Apps Script web-app responses.

## Cloudflare Pages deployment
Connect https://github.com/arvindbishnoi11/eduapp to Cloudflare Pages:
- Framework preset: None
- Build command: leave blank
- Build output directory: `/`
- Root directory: `/`

No environment variables are required for the static frontend once the Apps Script URL is pasted in `src/main.js`. The private JSON and Firebase API key are kept in Apps Script Script Properties, not Cloudflare Pages.

## Sheet structure
Create one tab for each course with a name matching one of:
- `JEE`
- `NEET`
- `Class 11` (also matches `11th` or `XI`)
- `Class 12` (also matches `12th` or `XII`)

The current frontend displays the first row as column headings and subsequent rows as data. Your existing tab names and column headers have not yet been inspected, so the UI deliberately renders the sheet rows generically rather than assuming a question/answer schema.

## Free-tier notes
Cloudflare Pages and Apps Script offer free quotas, not unlimited usage. Apps Script has execution and URL Fetch quotas; Google Sheets API has per-minute quotas. For large concurrent traffic, cache results and consider a database later. Firebase Authentication may have plan-dependent limits and terms; check the current Firebase pricing page before launch.
