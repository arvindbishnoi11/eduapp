# EasyGame

Free-tier educational learning portal for JEE, NEET, Class 11 and Class 12.

## Architecture
- Cloudflare Pages Free: static frontend hosting
- Firebase Authentication: email/password login
- Cloudflare Pages Functions: secure server-side Google Sheets bridge
- Google Sheets: course content

No Firebase Functions and no Cloudflare Worker are required.

## Important: credentials and .env
The Google service-account key must be created in **JSON** format. The previously uploaded key must be revoked because it was exposed in a chat attachment. Create a fresh key only after revoking the old one.

**Do not commit the service-account JSON or a populated .env file to GitHub. Do not add the private JSON key to Cloudflare Pages variables.** This site is a static frontend; any secret embedded in its build can be downloaded by visitors. Cloudflare Pages environment variables are not a secure place for a key that browser code needs to read.

The service-account JSON belongs in Cloudflare Pages **Secrets** (server-side), under `SHEET_JSON`. The Firebase web API key is public client configuration and is already configured in `src/main.js`.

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
4. Share the spreadsheet with the service-account email above as **Editor** because EasyGame can create the missing `Tests` and `Results` tabs and write their header rows automatically. Existing tabs and data are not overwritten.
5. In Cloudflare Pages → Settings → Variables and secrets, add `SHEET_JSON` as an encrypted **Secret** containing the complete service-account JSON. Add it to the Production environment (and Preview too if you test preview deployments).
6. Redeploy the Pages project so the Pages Function receives the secret.
7. Ensure the spreadsheet is shared with `examcrack@long-disk-515710-g2.iam.gserviceaccount.com` as Viewer and Google Sheets API is enabled in that service account's Cloud project.

The `/api/sheets` Cloudflare Pages Function checks the Firebase sign-in token before returning spreadsheet data. It reads the spreadsheet ID configured in `functions/api/sheets.js`. The setup action can create only the fixed `Tests` and `Results` tabs and their header rows. It does not overwrite existing tabs or existing data. Student test attempts/results are not yet written by an exam engine.

## Cloudflare Pages
Connect the GitHub repository `arvindbishnoi11/eduapp` to Cloudflare Pages:
- Project name: `easygame`
- Production branch: `main`
- Framework preset: **None**
- Build command: leave blank
- Build output directory: `/`
- Root directory: `/`

Set `SHEET_JSON` as an encrypted Pages Secret. Never expose it to browser code, commit it to GitHub, or use a `VITE_`/`PUBLIC_` variable name.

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
- Include an `Email` column for every result row. The dashboard only shows rows whose Email matches the signed-in Firebase account; rows without an Email column are hidden. The app filters result rows by the signed-in student's Email.

The onboarding flow asks for a display name, JEE/NEET, and Class 11/Class 12/Dropper. The display name is saved to Firebase Authentication; exam/class preferences are currently saved in that browser's local storage, not synced between devices. The dashboard reads the Tests and Results tabs through the Cloudflare Pages Function. The current app is not yet a test-taking engine and does not submit attempts or calculate server-verified results.

## Free-tier notes
Cloudflare Pages, Apps Script, Firebase Authentication and Google Sheets have free quotas/limits, not unlimited capacity. Review the current quotas before a large public launch.
