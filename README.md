# EasyGame

A responsive educational learning portal for JEE, NEET, Class 11 and Class 12.

## Stack
- Static frontend (HTML, CSS, JavaScript modules)
- Firebase Authentication (Firebase project: `easygame-de150`)
- Google Sheets-backed course data via a secure server-side API (integration endpoint to be deployed separately)
- Cloudflare Pages hosting

## Run locally
Use any static development server, for example:
```bash
npx serve .
```

## Firebase setup
In Firebase Console → Authentication → Sign-in method, enable **Email/Password**.

The Firebase web config is in `src/main.js`. Firebase web API keys and app IDs are public client configuration; protect the project with Firebase Security Rules, authorized domains and appropriate API restrictions.

## Google Sheets credentials
Never add a Google service-account JSON key to this repository or browser code. Store the complete JSON as a Firebase Functions Secret named:
`GOOGLE_SERVICE_ACCOUNT_JSON`

The service account email must have access to the spreadsheet. The Sheet ID is:
`1-h-wDrEhhmH1vi_BXsfvEgWkW6K4uhwzMNOuipm3UZE`

The sheet tab names and column headers are still needed to wire up course, lesson, question and result data.

## Cloudflare Pages
Connect this GitHub repository and set:
- Build command: leave empty
- Build output directory: `/`

No Cloudflare Worker is used by this frontend.
