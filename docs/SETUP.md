# Setup guide

Order matters: do steps 1–3 before the first deployment, then verify with step 6.

## 1. Firebase (Authentication) — project `easygame-de150`

1. Firebase Console → **Authentication → Sign-in method** → enable **Email/Password**.
2. **Authentication → Settings → Authorized domains** → add your Pages domain (e.g. `easygame.pages.dev`) and any custom domain.
3. The public web config is already in `src/config.js` (apiKey `AIzaSy…AFbtk4`, authDomain `easygame-de150.firebaseapp.com`, projectId `easygame-de150`). It is safe to expose — it identifies the project, it is not a credential.
4. Server-side verification uses Google's `identitytoolkit` `accounts:lookup` endpoint with the same web API key, so **no Firebase Admin SDK or service account is needed**. (An optional `FIREBASE_API_KEY` variable can override the key.)

Email templates (password reset) can be customised under Authentication → Templates.

## 2. Google Sheets — existing spreadsheet preserved

Spreadsheet ID: `1tNqp66KgAnnhCRceOPkZubl1C-pMK_olzJkBlKGEnE4` (unchanged from the original project).
Service account: `examcrack@long-disk-515710-g2.iam.gserviceaccount.com`.

1. **Revoke the previously exposed service-account key** (Google Cloud Console → IAM & Admin → Service Accounts → Keys → delete the old key). It was shared in a chat attachment and must be considered compromised.
2. Create a replacement key, type **JSON**. Keep the file private.
3. Enable the **Google Sheets API** in that Google Cloud project.
4. Share the spreadsheet with the service-account e-mail as **Editor** — EasyGame creates missing tabs and header columns automatically (never overwrites existing ones; see `docs/DATA_MODEL.md`).
5. Cloudflare Pages → your project → **Settings → Variables and Secrets** → add `SHEET_JSON` as an **encrypted Secret** containing the complete JSON (paste it as one line). Add it to **Production** (and Preview if you use preview deployments).
6. Redeploy so the Functions receive the secret.

The full tab/column list is in `docs/DATA_MODEL.md`. The legacy tabs (`JEE`, `NEET`, `Class 11`, `Class 12`, `Tests`, `Results`) are left untouched; `Tests` and `Results` keep their original header columns verbatim and new columns are appended to the right.

## 3. Cloudflare Pages

Connect the GitHub repository `arvindbishnoi11/eduapp`:

- Project name: `easygame` · Production branch: `main`
- Framework preset: **None** · Build command: empty · Build output directory: `/` · Root directory: `/`

Pages picks up `functions/` automatically. `_redirects` provides the SPA fallback.

Recommended (not required): add a Cloudflare **rate-limiting rule** for `/api/*` (the in-Function limiter is per-isolate only; see `docs/FEATURES.md` → Known limitations).

## 4. YouTube video playback and optional bulk import

**Normal course creation and lecture playback do not need a YouTube Data API key.** Admins paste a YouTube watch, Shorts, embed or youtu.be URL into a lecture; the app extracts its video ID and plays it in the embedded YouTube IFrame player. The IFrame player does not require `YOUTUBE_API_KEY`.

The key below is only for the optional bulk-import tool that fetches playlist/channel metadata.

1. Google Cloud Console → APIs & Services → enable **YouTube Data API v3**.
2. Create an **API key** (restrict it to the YouTube Data API v3; optionally restrict by Cloudflare IP ranges is not possible — keep the key server-side only).
3. Pages → Settings → Variables and Secrets → add `YOUTUBE_API_KEY` (encrypted) → redeploy.

Without the key, optional bulk import is unavailable; manual lecture creation and embedded playback continue to work. Quota: 1 unit per `videos` request (up to 50 videos), 1 unit per playlist page; the default daily quota is 10 000 units. Quota exhaustion is reported honestly and imports resume after the reset (midnight Pacific).

## 5. Super Admin provisioning (automatic, server-side)

The permanent Super Admin is compiled into the backend as `SUPER_ADMIN_EMAIL` (default `arvindbishnoi@gmail.com`).

1. Create the Firebase account with exactly that e-mail (Authentication → Users → Add user, or sign up on the site).
2. Sign in once. `functions/_lib/context.js` writes an `Admins` row (`Role: super_admin`, `Permissions: ALL`, `CreatedBy: system`) and every later request resolves full permissions for that e-mail regardless of the sheet.
3. The admin API refuses to suspend, demote or remove that row (`guardAdminMutation`), and normal signup can never grant admin.

To change the Super Admin e-mail, set the `SUPER_ADMIN_EMAIL` variable (takes effect on the next request).

## 6. Verify

1. `GET https://<domain>/api/health` → `configuration.sheetsSecretConfigured: true`, `youtubeApiConfigured` only if you use optional bulk import.
2. Sign in as the Super Admin → **Admin → System Diagnostics**: Google Sheets check (latency, spreadsheet title, missing tabs = []), schema check, YouTube check. Nothing is faked: an unconfigured integration shows "Failed"/"Not configured" with setup hints.
3. **Admin → Administrators → Add administrator** to create staff accounts (see next section).

## 7. Creating administrators and granting permissions

Only the Super Admin sees **Admin → Admin Management** and **Admin → Permissions**.

- Add by e-mail (the person signs in with that Firebase/Google e-mail), pick a **preset** (Content Manager, Test Manager, Student Support, Batch Manager, Notification Manager, Analytics Viewer) or a **custom preset** created on the Permissions tab, or type explicit permission keys.
- Suspend / reactivate / remove at any time. Every change is written to the `AuditLogs` tab.
- Administrators see only the admin sections their permissions allow (the list comes from `/api/session`); the server checks the permission again on every request, so hiding a menu item is never the only protection.

Permission keys are listed in `functions/_lib/rbac.js` (`PERMISSION_CATEGORIES`), grouped as students, batches, lectures, tests, banners, notifications, feedback, codes and analytics.

## 7b. If the admin panel stops responding ("nothing works")

The panel no longer fails silently. When `/api/session` cannot be resolved while
you are signed in, every admin/app route renders a **recovery screen** that names
the failing dependency, shows the server's error code and lists the exact fix.
Nothing is ever "reset" from the browser, and no spreadsheet data is touched.

Check in this order — each item is a real cause seen in practice:

1. **`/api/health`** → `configuration.sheetsSecretConfigured` must be `true`.
   `false` means `SHEET_JSON` is missing, invalid JSON, or missing
   `client_email`/`private_key` in the environment that is serving the request
   (Production **and** Preview are separate sets of variables).
2. **`SHEET_JSON` is unreplaced or the key was revoked.** `docs/SETUP.md` step 2
   requires the previously shared service-account key to be deleted. A deleted
   key makes Google answer `invalid_grant`; add the new JSON and redeploy.
3. **Sheets API disabled or spreadsheet not shared.** The service-account e-mail
   (`…iam.gserviceaccount.com`) must be an **Editor** of the spreadsheet, and the
   Google Sheets API must be enabled in that Google Cloud project.
4. **Firebase mismatch.** A 401 with "Firebase session verification failed" means
   the web API key in `src/config.js` does not belong to the project that issued
   the token, or Email/Password sign-in is disabled, or the site's domain is not
   an Authorized domain.
5. **Stale cached bundle.** Hard-reload once (Ctrl/Cmd+Shift+R) after a deploy.

`schema bootstrap is automatic`: missing tabs and missing header columns are
created on the first write, one tab at a time, and a tab that Google rejects is
reported in **Admin → System Diagnostics → Sheets schema** without blocking the
rest. If Google keeps rejecting one tab name, rename that tab and it is picked up
automatically — you never need to delete or recreate the spreadsheet.

## 8. Local development

```bash
cp .dev.vars.example .dev.vars    # fill in SHEET_JSON (and YOUTUBE_API_KEY)
npm run dev                       # wrangler pages dev . --port 8788
```

`npm run serve` is a static-only preview (no `/api/*`): useful for UI work, it deliberately answers 501 on API routes instead of mocking data.
