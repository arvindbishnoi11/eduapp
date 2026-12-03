# Testing

## Automated checks (run in the build environment)

| Command | What it does | Result at delivery |
|---|---|---|
| `npm run verify` | all three below in sequence | green |
| `npm run check` | `scripts/check-syntax.mjs` (`node --check` on every file under `src/`, `functions/`, `tests/`, `scripts/`) + `scripts/check-imports.mjs` (every relative import resolves to an existing file **and** every named import is actually exported — this caught five wrong relative paths that would have broken `/api/content`, `/api/health`, `/api/public/settings`, `/api/banners/track`, `/api/notifications/read` in production) | 97/97 files parse, all imports resolve |
| `npm run lint` | ESLint 9 (`eslint.config.mjs`, flat config, no framework plugins): `no-undef`, unused imports/variables, useless escapes, constant conditions across `src/`, `functions/`, `tests/`, `scripts/`. Caught 7 real defects the syntax check cannot see (unimported `publicAttempt`/`confirmDialog`, a `paint()` call missing its `route` argument, an undefined `row` in the achievement editor, a function reassignment). | 0 errors, 0 warnings |
| `npm test` | `node --test "tests/**/*.test.js"` | **102 tests, 102 pass, 0 fail** |

### Test suites

| File | Covers |
|---|---|
| `tests/rbac.test.js` | Super Admin immunity (cannot be suspended/demoted/removed, cannot be created as a duplicate), permission presets, `can()`/`requirePermission`, suspended admins lose everything, visible admin sections |
| `tests/xp.test.js` | Heartbeat validation: credit ≤ real elapsed, seeks rejected, pauses, long gaps, per-minute ledger keys, daily cap, completion at 90 % |
| `tests/levels.test.js` | Level ladder incl. extended ladder past the last configured level, projected level, achievements round-trip (`serializableAchievements`/`mergeAchievements`), built-in rule restoration |
| `tests/scoring.test.js` | All 7 question types, partial credit, negative marking (+4/−1, toggle, `-1` normalisation so a wrong answer never adds marks), rank/percentile gating (`MIN_ATTEMPTS_FOR_RANK`), bulk import parser |
| `tests/validate.test.js` | Text/e-mail/URL/deep-link/date sanitisation |
| `tests/sheetmap.test.js` | 23 tabs, header names, legacy `Tests`/`Results` headers preserved, row⇄object mapping |
| `tests/resources.test.js` | Content API contracts: partial updates keep existing code/banner settings, students never receive admin-only serialisations (access codes, answers, targeting), batch visibility rules, audience/window targeting |
| `tests/testengine.test.js` | Start/autosave/submit flow against an in-memory repo: server-side grading, legacy `Results` row, idempotent submit, rank only with enough attempts, per-test negative marking |
| `tests/routes.test.js` | Every Pages Function is invoked the way Cloudflare calls it (single `context` object): handlers exist, unauthenticated calls → 401 `AUTH_REQUIRED` JSON, forged tokens rejected, public routes answer without secrets, 405 with `Allow`, dynamic params flow through the context |
| `tests/repo-writes.test.js` | Repo write path against an in-memory Sheets client: row numbers are real sheet rows even with blank rows in between (an edit used to overwrite a *different* record), delete + update in one request keeps rows consistent, schema bootstrap survives a tab Google rejects, a second bootstrap never duplicates tabs, legacy header order preserved, inserts batched |
| `tests/modal-render.test.js` | Admin UI under jsdom: every admin module imports, drawer footers contain Cancel/Save (they used to be dropped — the cause of "buttons do nothing"), required fields block submission with a visible message, a failed save keeps the drawer open, and the Batches page opens its create drawer from the toolbar |

### Static preview smoke test

`node scripts/serve.mjs` was started and probed with `curl`:

| Path | Result |
|---|---|
| `/`, `/dashboard`, `/admin/settings` | 200 `text/html` (SPA fallback via the same rule as `_redirects`) |
| `/src/main.js`, `/src/features/admin/governance.js` | 200 `text/javascript` |
| `/src/styles/features.css` | 200 `text/css` · `/favicon.svg` 200 `image/svg+xml` |
| `/api/session` | 501 JSON `PREVIEW_WITHOUT_BACKEND` (static preview never fakes API data) |
| `/.dev.vars`, `/package.json`, `/tests/rbac.test.js` | 404 (never served) |
| `/nonexistent.css` | 404 (only extension-less routes fall back to the SPA) |

## What could *not* be executed here (and why)

The build sandbox has no `SHEET_JSON`, no YouTube key, no Firebase project access and no browser. Therefore:

- No request reached Google Sheets, Firebase or YouTube.
- No click-through of the UI in a real browser was performed. The frontend is covered by syntax + import/export checks, CSS-class audit (every `class:` used in `src/**/*.js` has a rule in `src/styles/*.css`), and contract reviews of every `api.*` call against the route implementations.

The 14 **acceptance workflows** in `docs/FEATURES.md` are the post-deployment test plan. Run them in order on the deployed site; each states the expected observable result and the exact error code for negative cases.

## Local full-stack testing

```bash
cp .dev.vars.example .dev.vars   # SHEET_JSON (+ YOUTUBE_API_KEY)
npm run dev                      # http://localhost:8788 — Pages Functions + static site
npm test && npm run check
```

Use a throwaway copy of the spreadsheet for destructive tests (deleting batches/tests), or create test records with recognisable names and delete them afterwards; nothing in the app deletes existing student rows except explicit admin removal of a batch/test/lecture (which also removes dependent watch sessions/questions, never attempts or results).
