# EasyGame

Premium learning platform for **Class 11 / 12, JEE and NEET** students — batches, lecture series, YouTube lecture player with verified watch progress, a seven-type test engine graded on the server, XP/levels/achievements/leaderboards, banners, notifications, feedback and a granular-RBAC admin panel.

| Layer | Technology |
|---|---|
| Frontend | Static ES modules in `src/` (no build step), vanilla DOM, design tokens + CSS in `src/styles/`, Firebase SDK v13 from the official gstatic ESM CDN |
| Backend | **Cloudflare Pages Functions** (`functions/api/**`) — every request verifies the Firebase ID token, resolves permissions server-side and talks to storage through one repository layer |
| Auth | **Firebase Authentication** (email/password) — unchanged from the original project |
| Storage | **Google Sheets** (existing spreadsheet, existing tabs preserved) through the modular repository layer (`functions/_lib/repo.js`); Firestore-ready interfaces documented in `docs/DATA_MODEL.md` |
| Video | YouTube embedded IFrame player — manual video links and playback need **no YouTube Data API key**; optional bulk playlist import can use a server-side key |

## Quick start

```bash
npm install            # no runtime dependencies; devDependencies = ESLint only
npm run verify         # check + lint + test (what CI should run)
npm run check          # syntax check of every JS file + static import/export check
npm run lint           # ESLint (no-undef, unused imports, …) over src/, functions/, tests/, scripts/
npm test               # 81 unit + route smoke tests (node:test)
npm run serve          # static preview of the frontend on http://0.0.0.0:8080 (no API)
npm run dev            # full stack locally: wrangler pages dev (Pages Functions + /api) on :8788
```

`npm run dev` needs secrets for anything beyond the public routes: copy `.dev.vars.example` to `.dev.vars` and fill in `SHEET_JSON` (see `docs/SETUP.md`). Never commit `.dev.vars`.

## Configuration (all server-side — Cloudflare Pages → Settings → Variables and Secrets)

| Variable | Required | Purpose |
|---|---|---|
| `SHEET_JSON` | **yes** | Complete Google service-account JSON (one line). Used to call the Google Sheets API from Pages Functions only. |
| `YOUTUBE_API_KEY` | no | Optional only: enables bulk playlist/video metadata import. Not needed to add a lecture manually or play embedded YouTube videos. |
| `SHEET_ID` | no | Overrides the compiled-in spreadsheet ID (`1-h-wDrEhhmH1vi_BXsfvEgWwW6K4uhwzMNOuipm3UZE`). |
| `SUPER_ADMIN_EMAIL` | no | Overrides the permanent Super Admin e-mail (default `arvindbishnoi@gmail.com`). |
| `FIREBASE_API_KEY` | no | Overrides the Firebase web API key used for server-side token verification. |

There are **no** `VITE_*`/`PUBLIC_*` secrets and no service-account material in the frontend. `src/config.js` holds only the public Firebase web config (which is not a credential).

Full setup, Super Admin provisioning and admin creation: **`docs/SETUP.md`**.
Route reference: **`docs/API.md`** · Sheets/Firestore data model: **`docs/DATA_MODEL.md`** · Features, acceptance workflows, limitations: **`docs/FEATURES.md`** · Test results: **`docs/TESTING.md`**.

## Repository layout

```
index.html                  app shell (boot screen, #app, #modal-root, #toast-root, SEO/OG/JSON-LD)
_redirects                  SPA fallback → /index.html (Cloudflare Pages)
src/main.js                 router bootstrap, route table, guards (navigation only — the server re-checks everything)
src/config.js               public Firebase config + enumerations (exams, classes, languages, feedback categories)
src/core/                   dom, icons, auth, api, store, router, theme, toast, modal, format, chart, anim
src/ui/shell.js             five layouts: public, auth, bare (onboarding), app (student), admin
src/features/public/        marketing homepage (data-driven from /api/public/settings)
src/features/auth/          login / signup / reset + 5-step onboarding
src/features/student/       dashboard, library (batches/series/lectures/explore), watch player, assessment, gamification, account
src/features/admin/         overview+analytics, students, content manager, youtube import, assessment, feedback, governance
src/styles/                 tokens, base, components, layout, features (dark-first, light theme via [data-theme=light])
functions/_lib/             env, http, validate, rbac, levels, xp, scoring, sheetmap, sheets, encoding, auth, repo, audit, ratelimit, youtube, context, serialize, resources, gamification, testengine
functions/api/              one file per route (see docs/API.md)
apps-script/Code.gs         legacy Apps Script backend — left intact, no longer used by the app
scripts/                    check-syntax.mjs, check-imports.mjs, serve.mjs
tests/                      node:test suites (pure logic + route smoke tests)
docs/                       setup, API, data model, features, testing
```

## Security model (summary)

- The **Super Admin is a server-side constant** (`SUPER_ADMIN_EMAIL`). It is provisioned into the `Admins` tab the first time that account signs in, cannot be granted through signup, and no admin API call can suspend, demote or remove it.
- Every `/api/*` request (except `/api/health` and `/api/public/settings`) carries a Firebase ID token that is verified with Google's identity toolkit **on the server**; permissions are resolved from the `Admins` tab per request. The browser never sends roles, XP, scores, batch access or ranks, and the server never trusts them.
- Watch time, XP, streaks, scores, negative marking, ranks and percentiles are computed only in Pages Functions. Correct answers are never serialised to students before a result is released.
- Secret-bearing serialisers (`adminTest`, `adminQuestion`, `serializeCode`) are reachable only through permission-checked admin branches; unit tests pin this.

## Deployment

1. Push to `main`. Cloudflare Pages (project `easygame`, framework preset **None**, output directory `/`) deploys the static site and `functions/` automatically.
2. Add the secrets above to the **Production** environment and redeploy.
3. Open `https://<your-pages-domain>/api/health` — it reports which integrations are configured (booleans only).
4. Sign in once with `arvindbishnoi@gmail.com` → the Super Admin is created; open **Admin → Diagnostics** to confirm Sheets connectivity and that any missing tabs/columns were created.
