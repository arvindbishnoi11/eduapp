# EasyGame

Free-tier educational learning portal for JEE, NEET, Class 11 and Class 12.

## Architecture
- Cloudflare Pages Free: static frontend hosting
- Firebase Authentication: email/password login
- Google Apps Script: free-tier secure server-side bridge
- Google Sheets: course content

No Firebase Functions and no Cloudflare Worker are required.

## Important: credentials and .env
The Google service-account key must be created in **JSON** format. The previously uploaded key must be revoked because it was exposed in a chat attachment. Create a fresh key only after revoking the old one.

**Do not commit the service-account JSON or a populated .env file to GitHub. Do not add the private JSON key to Cloudflare Pages variables.** This site is a static frontend; any secret embedded in its build can be downloaded by visitors. Cloudflare Pages environment variables are not a secure place for a key that browser code needs to read.

The service-account JSON belongs in Google Apps Script **Script Properties** (server-side), under `GOOGLE_SERVICE_ACCOUNT_JSON`. The Firebase web API key is public client configuration and is already configured in `src/main.js`.

## Firebase setup
Firebase project: `easygame-de150`

In Firebase Console:
1. Authentication → Sign-in method → enable **Email/Password**.
2. Authentication → Settings → Authorized domains → add your actual Pages domain (for example `easygame.pages.dev` after it has been created).

## Google Sheets setup
Spreadsheet ID:

`1-h-wDrEhhmH1vi_BXsfvEgWwW6K4uhwzMNOuipm3UZE`

Service-account email:

`examcrack@long-disk-515710-g2.iam.gserviceaccount.com`

1. In Google Cloud Console, revoke/delete the previously exposed service-account key.
2. Create a replacement service-account key and choose **JSON** as the key type. Keep the downloaded file private.
3. Ensure **Google Sheets API** is enabled in the service account's Google Cloud project.
4. Share the spreadsheet with the service-account email above as **Viewer** (read-only access is enough for the current app).
5. Open https://script.google.com/ and create a new Apps Script project.
6. Copy `apps-script/Code.gs` from this repository into the Apps Script editor and save.
7. Apps Script → Project Settings → Script Properties: add:
   - `GOOGLE_SERVICE_ACCOUNT_JSON` = the complete contents of the new JSON key file
   - `FIREBASE_API_KEY` = Firebase web API key for `easygame-de150`
8. In the Apps Script editor, run `testConnection` once and approve permissions. It should log the spreadsheet tab names.
9. Deploy → New deployment → **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Deploy and copy the Web app URL ending in `/exec`.
10. In `src/main.js`, replace `PASTE_APPS_SCRIPT_WEB_APP_URL_HERE` in `SHEETS_API_URL` with that URL, then commit the change. This URL is not a private key.

The endpoint checks a Firebase sign-in token before returning spreadsheet data. The current implementation is read-only; it does not write student attempts or results.

## Cloudflare Pages
Connect the GitHub repository `arvindbishnoi11/eduapp` to Cloudflare Pages:
- Project name: `easygame`
- Production branch: `main`
- Framework preset: **None**
- Build command: leave blank
- Build output directory: `/`
- Root directory: `/`

No Pages environment variables are needed for the current static frontend. The private JSON stays in Apps Script Script Properties, not GitHub or Pages.

## Sheet structure
Create tabs named to match the course tracks:
- `JEE`
- `NEET`
- `Class 11` (also matches `11th` or `XI`)
- `Class 12` (also matches `12th` or `XII`)

The first row is displayed as table headings; later rows are displayed as data. The student dashboard reads the following optional tabs (first row must contain headers):

### `Tests` tab
Recommended columns: `Test Name`, `Subject`, `Start DateTime`, `End DateTime`, `Duration`, `Status`, `Description`.
- Status values: `Live`, `Upcoming`, `Completed` (the app also infers status from start/end dates).
- A test marked Live is displayed as live; the current UI is a test listing, not an exam-taking engine.

### `Results` tab
Recommended columns: `Test Name`, `Date`, `Score`, `Total Marks`, `Percentage`, `Rank`.
- Each row appears in the results list and contributes to the dashboard summary where numeric score data is available.
- Include an `Email` column for every result row. The dashboard only shows rows whose Email matches the signed-in Firebase account; rows without an Email column are hidden. The Apps Script endpoint remains read-only.

The onboarding flow asks for a display name, JEE/NEET, and Class 11/Class 12/Dropper. The display name is saved to Firebase Authentication; exam/class preferences are currently saved in that browser's local storage, not synced between devices. The dashboard reads the Tests and Results tabs through the Apps Script endpoint. The current app is not yet a test-taking engine and does not submit attempts or calculate server-verified results.

## Free-tier notes
Cloudflare Pages, Apps Script, Firebase Authentication and Google Sheets have free quotas/limits, not unlimited capacity. Review the current quotas before a large public launch.
