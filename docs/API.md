# API reference (Cloudflare Pages Functions)

All routes live under `/api/*` and return JSON. Successful responses are `{ ok: true, ...payload }`; errors are `{ ok: false, code, error }` with a meaningful HTTP status (400 validation, 401 auth, 403 permission, 404 missing, 405 method, 409 conflict, 429 rate limit, 5xx unexpected).

**Authentication** — every route except `GET /api/health` and `GET /api/public/settings` requires `Authorization: Bearer <Firebase ID token>`. The token is verified server-side; the principal (uid, e-mail, admin permissions, Super Admin flag) is derived on the server.

**Rate limits** (per isolate, per IP+path, per minute): reads 180, writes 40, heartbeat 240, import 12, code redemption 10, test endpoints 60, session 60.

Pages passes a single `context` object (`{ request, env, params }`) to handlers; `withApi()` accepts that form (and the older `(request, env, options, handler)` form for convenience).

## Public

| Route | Description |
|---|---|
| `GET /api/health` | Liveness + configuration booleans (never secret material). |
| `GET /api/public/settings` | Homepage data: `batches`, `series`, `lectures`, `banners`, `featureFlags`, `announcements`, `homepage` section config; `configured:false` when `SHEET_JSON` is missing (built-in defaults are returned). |

## Session & profile

| Route | Body / query | Response |
|---|---|---|
| `GET /api/session` | – | `user, role, isAdmin, superAdmin, permissions, adminSections, profile, stats, level, levels, achievements, xpRules, featureFlags` |
| `GET/PUT/POST /api/profile` | `{ name, exam, level|classLevel, targetYear, language, dailyGoalMinutes, goals, onboarded }` | `{ profile, stats }` — the onboarding wizard and profile editor both save here (synced across devices) |

## Content — `/api/content/:resource[/:id]`

Resources: `batches, series, lectures, tests, questions, banners, notifications, feedback, codes, attempts, notes, bookmarks`.

- `GET /api/content/:resource` → `{ items, total, admin? }`. Students receive serialised, access-filtered lists (drafts hidden, secret batches only when enrolled, exam/class scoped, scheduled/expired notifications hidden, answers never included). Admins with the view permission receive the full list (tests incl. access code, questions incl. answers, banners/notifications incl. targeting).
  - `lectures?seriesId=&batchId=&continue=1&limit=` · `series?batchId=` · `questions?testId=` (students) · `banners?placement=` · `notes?lectureId=` · `attempts?testId=`
  - `codes` cannot be listed by students (400).
- `POST /api/content/:resource` → `{ item, id }` (admin; `questions` also accepts `{ bulk: "<json|csv>", testId }` → `{ items, total, errors }`; `feedback` is student-writable; `notes`/`bookmarks` are student-owned upsert/toggle).
- `GET /api/content/:resource/:id` → `{ item }` with ownership checks for `attempts, feedback, notes, bookmarks` and permission checks for `questions, codes`.
- `PUT /api/content/:resource/:id` → `{ item }` (admin; `attempts` cannot be edited).
- `DELETE /api/content/:resource/:id` → `{ deleted }` (admin; deleting a test removes its questions, deleting a lecture removes its watch sessions).

Field names accepted per resource are defined by the parsers in `functions/_lib/resources.js` (`parseBatch, parseSeries, parseLecture, parseTest, parseQuestionRow, parseBanner, parseNotification, parseCode`). Highlights: tests use `title, subject, description, instructions, exam, classLevel, batchId, durationMin, maxMarks, passingMarks, negativeMarking, difficulty, visibility(all|batch), accessCode, startAt, endAt, resultAt, status`; questions use `testId, number, type, text, image, options[], answer, marks, negativeMarks, explanation, difficulty, subject, chapter, solution`.

## Progress & gamification

| Route | Body / query | Response |
|---|---|---|
| `POST /api/progress/heartbeat` | `{ lectureId, playerState, positionSec, durationSec }` every ~15 s while playing | `{ creditSeconds, reason, xpGained, totalXp, dailyXp, dailyXpLimit, xpPerMinute, pendingSeconds, level, levelUp, levelsCrossed, newAchievements[], progress, streak, streakChanged, completed }` — XP is computed from real elapsed time; seeks/pauses/long gaps are rejected with `reason` |
| `GET /api/leaderboard` | `scope=weekly|monthly|overall|batch`, `exam=JEE|NEET`, `batchId=`, `limit=` | `{ items[{uid,name,level,xp,streak,rank}], me, total, note }` — only public profile fields |
| `POST /api/codes/redeem` | `{ code }` | `{ redeemed, unlocked{type,id,name,path}, remainingUses }` or 400/404 with `CODE_REVOKED / CODE_EXPIRED / CODE_EXHAUSTED / CODE_RESTRICTED / CODE_ALREADY_USED` |
| `POST /api/notifications/read` | `{ ids[] }` · `{ id, unread:true }` · `{ all:true }` · `DELETE { id }` | `{ marked }` / `{ unread }` / `{ dismissed }` |
| `POST /api/banners/track` | `{ id, event: "impression"|"click" }` | `{ tracked }` |

## Tests

| Route | Body | Response |
|---|---|---|
| `POST /api/tests/attempt` | `{ testId }` | `{ payload{attemptId, questions[], answers, timeLeftSec, title, negativeMarking, durationMin}, resumed }` or `{ alreadySubmitted, result }` — questions never include answers |
| `GET /api/tests/attempt?attemptId=` | – | resume payload / result |
| `PUT /api/tests/attempt` | `{ attemptId, answers, timeSpentSec }` | `{ saved, timeLeftSec }` or `{ expired, submitted, result }` when the timer ran out |
| `POST /api/tests/submit` | `{ attemptId, answers?, timeSpentSec? }` | `{ result }` — server-graded `publicAttempt` (score, accuracy, correct/incorrect/unattempted, subject/chapter summaries, rank/percentile only when ≥ `MIN_ATTEMPTS_FOR_RANK`, `detail` after release) |

Question types: `single, multiple, numerical, integer, truefalse, assertion, match`. Default marking +4 / −1, configurable per question and per test.

## YouTube import

`POST /api/youtube/import` `{ url, kind?: video|playlist|channel|multi, maxVideos?, save?: { seriesId, batchId, teacher, subject, chapter, status }, selectedIds? }`

- Without `save`: preview only → `{ kind, playlist?, channel?, videos[{youtubeId,title,description,thumbnail,durationSec,channel,publishedAt,views,duplicate,unavailable}], invalid[], quotaUsed, truncated }`.
- With `save`: creates lectures for the selected, non-duplicate videos → `{ kind, imported[], count, duplicatesSkipped, unavailable, quotaUsed }`.
- Errors: `YOUTUBE_NOT_CONFIGURED`, `YOUTUBE_INVALID_URL`, `YOUTUBE_QUOTA`.

## Admin

| Route | Permission | Notes |
|---|---|---|
| `GET /api/admin/students?search=&exam=&classLevel=&status=&limit=&offset=` · `?uid=` | `students.view` (+`students.search`) | list → `{ students, total }`; single → `{ student, stats, watchSessions, attempts, enrollments, feedbackCount }` |
| `PUT /api/admin/students` | `students.edit` / `students.suspend` | `{ uid, name?, exam?, classLevel?, dailyGoalMinutes?, status? }` |
| `GET /api/admin/analytics?from=&to=&exam=&classLevel=&batchId=` | `analytics.view` | `{ totals, charts, distributions, notes[] }` computed from stored rows only |
| `GET /api/admin/results?testId=&studentUid=&search=` · `?id=` | `tests.results` or `tests.attempts` | list → `{ items, total, includeDetail }`; single → `{ item, item.review[] }` for `tests.results` |
| `PUT /api/admin/results` | `tests.results` | `{ id, released }` publish/hold a result |
| `GET /api/admin/feedback?status=&category=&search=` | `feedback.view` | `{ items, total, statuses, categories }` |
| `PUT /api/admin/feedback` | `feedback.view` (+`feedback.reply` / `feedback.resolve`) | `{ id, reply?, status?, priority?, assignedTo?, internalNotes? }` |
| `DELETE /api/admin/feedback?id=` | `feedback.delete` | |
| `GET /api/admin/audit?action=&actor=&search=&limit=&offset=` | super admin or `students.view`/`analytics.view` | `{ rows[], total, actions[] }` |
| `GET /api/admin/settings` | super admin or `analytics.view` (read-only) | `{ editable, xpRules, levels, achievements, featureFlags, featureFlagCatalog, homepage, homepageSectionCatalog, announcements, levelUpSound, celebration, permissionPresets, builtinPresets, allPermissions, permissionCatalog }` |
| `PUT /api/admin/settings` | **super admin only** | any of `xpRules, levels, achievements, featureFlags, homepage, announcements, levelUpSound, celebration, permissionPresets` |
| `GET/POST/PUT/DELETE /api/admin/admins` | **super admin only** | list `{ admins, presets, catalog, allPermissions, superAdminEmail }`; create `{ email, name?, role?, preset?|permissions?, notes? }`; update `{ id, action?: suspend|reactivate, name?, notes?, role?, preset?|permissions?, grant?[], revoke?[] }`; delete `?id=`. The Super Admin row is protected (`SUPER_ADMIN_PROTECTED`). |
| `GET /api/admin/diagnostics` | any admin | `{ ok, checks{ firebase, googleSheets, cloudflareFunction, youtubeApi, firestore(optional), schema, recentErrors }, configuration, summary }` — live checks, booleans and safe identifiers only |

## Legacy bridge (preserved)

`GET /api/sheets?action=tabs|setup|diagnose|read&tab=` with a Bearer Firebase ID token → `{ ok, tabs|values|diagnostic, error, code, stage }`. The original contract is kept so any bookmarklet/script that used it keeps working; `setup` only creates missing tabs/headers and is accepted from administrators only (students get 403 `FORBIDDEN`).
