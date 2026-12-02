# Features, acceptance workflows and limitations

Legend: ✅ implemented and covered by automated tests · ✔ implemented, exercised only through static/route checks (needs live credentials for an end-to-end run) · ⚙ needs external configuration · ⚠ known limitation

## 1. Platform & design

| Requirement | Status | Notes |
|---|---|---|
| Premium dark-first UI (navy/charcoal/purple/violet/cyan), optional light theme | ✅ | Tokens in `src/styles/tokens.css`; `data-theme="light"`; toggle in the top bar and Settings, persisted in `localStorage` |
| Polished but performant animations; `prefers-reduced-motion` respected | ✅ | Short transitions only, SVG charts animate once, no heavy parallax; reduced-motion media query disables all animation |
| Mobile navigation | ✅ | ≤1024 px: sidebar becomes an off-canvas drawer + bottom tab bar; ≤640 px: single-column layouts, tables become scrollable |
| SEO / performance | ✅ | Semantic HTML, meta/OG/JSON-LD, `robots.txt`, `sitemap.xml`, preconnects, no framework runtime, inline SVG icons |
| Firebase Auth (email/password) kept, never a dummy login | ✅ | `src/core/auth.js` wraps Firebase SDK v13; server verifies every ID token |

## 2. Onboarding & profile

| Requirement | Status | Notes |
|---|---|---|
| 5-step onboarding: name → JEE/NEET → Class 11/12/Dropper → personalisation (target year, language, daily goal, goals) → dashboard | ✅ | `src/features/auth/onboarding.js`; guards send un-onboarded users to `/onboarding` |
| Profile synced to Firestore/user record (not localStorage) | ✅ | `PUT /api/profile` → `Students` row keyed by Firebase uid; editable at `/profile` |
| Existing students keep working | ✔ | The old `easygame-profile-{uid}` localStorage profile is read as a pre-fill fallback in onboarding; no data is deleted |

## 3. Dashboard (student)

Personalised dashboard with real data only: continue-watching (from `WatchSessions`), XP/level/streak (from `Students`), upcoming & live tests, recent results, unread notifications, recommended lectures (same subject), support card. Every card shows an honest empty state when there is no data — no fake numbers. ✔

## 4. Super Admin

`arvindbishnoi@gmail.com` is compiled into the backend (`SUPER_ADMIN_EMAIL`), provisioned server-side into `Admins` on first sign-in, holds every permission implicitly, and is protected from suspend/demote/remove (`guardAdminMutation`). Unit tests cover the protection matrix. ✅ (provisioning itself needs a live sign-in: ✔)

## 5. RBAC admin system

46 permissions in 9 categories, 6 built-in presets + custom presets (Super Admin-editable), per-admin permission lists, UI sections derived from permissions (`/api/session`), server-side `requirePermission` on every route, audit log of every admin action (actor, action, target, IP, detail). ✅ logic · ✔ UI

## 6. Batches & access codes

Unlimited batches with access type `public | free | private | secret | invite | premium`, draft/published/archived, scheduling window, teacher, thumbnail/banner, announcement, sort order. Secret batches are visible only after enrolment; enrolment comes from code redemption (or an admin adding an `Enrollments` row). Codes: generated or custom (A–Z0–9), max uses, one-time, per-student restriction, expiry, revoke/reactivate, usage tracking (`UsedCount`, `CodeRedemptions`), all validated server-side with distinct error codes. ✅ (redeem/validation logic tested) · ✔ UI

Payments for "premium" batches are **not** implemented (no payment gateway configured) — the type only labels the batch. ⚠

## 7. Lecture series & lectures

Series (subject/chapter/topic, batch, teacher, sort order, draft/published), lectures (YouTube URL/Shorts, series, batch, teacher, subject, chapter, number, duration, XP-rate override, resources, draft/published, published-at). Ordering via `SortOrder`/`Number`. ⚠ Drag-and-drop reordering in the admin UI is not implemented in this delivery — order is edited with numeric fields (`Sort order`, `Lecture number`) and persisted; the data model supports a later DnD UI without changes.

## 8. YouTube import

Single video, playlist, channel uploads (`/channel/UC…` URLs; includes Shorts) and multi-URL import; server-side metadata fetch with `YOUTUBE_API_KEY`; two-step preview → select → save; duplicate detection by video ID; private/deleted videos flagged `unavailable`; quota usage reported; `YOUTUBE_QUOTA` surfaced honestly. ⚙ needs `YOUTUBE_API_KEY` · ✔ UI

## 9. Lecture player

YouTube IFrame API with `enablejsapi`, resume from last position, heartbeat every 15 s (only while playing), progress bar, XP meter ("Ns to next XP"), level-up modal (sound + celebration, both switchable in Settings), notes (autosaved per lecture), bookmark toggle, report problem (pre-filled feedback), previous/next lecture navigation, autoplay-next fallback via navigation. Nothing is downloaded or re-hosted. ✔

## 10. XP gamification

5 XP per verified minute (configurable), per-minute ledger (`XpLedger`, keyed `lectureId:minute`), anti-cheat (credit ≤ real elapsed, seeks/pauses rejected, max chunk, min spacing, heartbeat gap), daily cap (default 4000), completion at 90 %, streak (consecutive active days), configurable level ladder (continues past the last configured level), configurable achievements (stat + threshold rules; built-ins restored by id), weekly/monthly/overall/JEE/NEET/batch leaderboards with only public fields. ✅ logic (`xp.test.js`, `levels.test.js`) · ✔ UI

## 11. Test engine

7 question types (`single, multiple, numerical, integer, truefalse, assertion, match`), question bank per test, single + bulk import (JSON array or CSV), exam interface with palette, autosave (`PUT /api/tests/attempt`), timer with server deadline and auto-submit, resume after reload, backend scoring with +4/−1 defaults, per-question marks, negative-marking toggle per test, partial credit for multiple-correct, subject/chapter summaries, scheduling (`Start/End DateTime`), result release time (`Result At`, admin hold/release), rank/percentile only with ≥ 5 comparable attempts (`MIN_ATTEMPTS_FOR_RANK`, otherwise `null` + reason — never fabricated). Legacy `Results` row written on submit. ✅ logic (`scoring.test.js`, `testengine.test.js`) · ✔ UI

## 12. Learning series, banners, notifications, feedback

- Learning series as a first-class content type (see §7). ✔
- Banner manager: placements (home hero, dashboard, tests, batch, lecture, series, results, sidebar, notifications), audience targeting (all/JEE/NEET/class/batch), exam/class filters, scheduling window, priority, active toggle, internal deep links only, impression/click counters via `POST /api/banners/track`. ✔
- Notifications: audience (all/JEE/NEET/class/batch/student), deep link, priority, icon/image, schedule (`SendAt`) and expiry, in-app inbox with unread badge, mark read/unread/all, dismiss. Works without any push infrastructure. ✔
- Feedback: categories, subject/description, related content, screenshot URL, admin inbox with statuses (New → Under Review → In Progress → Resolved/Rejected), priority, assignment, internal notes, student-visible replies, delete (permission-gated). ✔

## 13. Admin analytics & diagnostics

Analytics dashboard computed only from stored rows: totals (students, active, new, JEE/NEET, batches, series, lectures, tests, attempts, average performance, watch minutes, XP, feedback, banner clicks, notifications + read rate), daily charts (growth, active, XP, attempts), distributions (class, exam), batch popularity, lecture engagement, per-test performance, date/exam filters, and a `notes[]` list explaining anything that cannot be computed. Diagnostics page runs live checks (Firebase token, Sheets connectivity + schema, Cloudflare runtime, YouTube key, Firestore = optional/not configured, recent errors) with setup hints. ✔

## 14. Admin content builder

Declarative create/edit drawers for every content type with validation hints, preview via the student-facing pages, bulk tools (publish/unpublish, activate/deactivate, revoke/reactivate, copy code). ⚠ A free-form drag-and-drop page builder is not included; the homepage is composed from Super Admin-controlled sections (Admin → Settings → Homepage: toggle sections, announcement) and data-driven cards.

## 15. Storage layer & security

Modular repository (`functions/_lib/repo.js`) over Google Sheets with 23 tabs and automatic, non-destructive schema creation; Firestore-ready interface and rules documented in `docs/DATA_MODEL.md` (not enabled: needs a Firebase Admin service account). Server-side token verification, server-side RBAC, no client-trusted XP/scores/roles, serialisers strip answers/codes/other students' private data, per-route rate limits, request body size cap, security headers. ✅ logic · ✔ routes

## Acceptance workflows — what to run after deployment

These require live Firebase + Sheets credentials and were therefore **not** executed end-to-end in the build sandbox (no secrets, no browser). Each is written so the expected result is unambiguous.

1. **Signup → onboarding → dashboard**: create an account → 5 steps → dashboard shows your name, exam badge, 0 XP, empty states (no fake numbers). Reload → still onboarded (profile persisted server-side).
2. **Super Admin provisioning**: sign in as `arvindbishnoi@gmail.com` → "Admin panel" link appears → `Admins` tab now contains a `super_admin` row → Admin → Administrators shows it as *Protected*; attempts to suspend/remove it return 403 `SUPER_ADMIN_PROTECTED`.
3. **Create admin**: Administrators → Add (`teacher@example.com`, preset *Content Manager*) → that account signs in → sees only Batches/Series/Lectures/YouTube; `/admin/students` shows "no access"; `GET /api/admin/students` returns 403.
4. **Batch + secret code**: Batches → create *JEE 2027 Dropper* (`secret`, publish) → Access Codes → create code (max 10) → student A opens Batches: not listed → Redeem → unlocked → batch visible; student B without code gets 404 on `/batches/:id`; 11th redemption fails with `CODE_EXHAUSTED`; revoke → further redemptions fail with `CODE_REVOKED`.
5. **YouTube import**: YouTube Import → paste a playlist URL → Fetch metadata → list with duplicates/unavailable flagged → select → Import as drafts → Lectures lists them in playlist order; import again → all flagged *already in library*, nothing duplicated. Without `YOUTUBE_API_KEY` the page says so and the API returns `YOUTUBE_NOT_CONFIGURED`.
6. **Watch lecture → XP**: publish a lecture → play 2 minutes → XP meter shows +10 XP (5/min) → pause → no XP accrues → seek to the end → no extra XP (`reason: seek`) → reload → resumes at the saved position; XP ledger shows 2 rows; daily cap stops accrual at 4000.
7. **Test flow**: Tests → create (+4/−1, 30 min) → Question Bank → bulk import 3 questions → publish → student starts → palette shows answered/unanswered → wait for timer → auto-submit → result shows server-computed score; Rank shows "—" with "not enough attempts" until 5 students have submitted; Admin → Results → Hold → student's detailed review hidden → Release → visible again.
8. **Leaderboards**: 5 students earn XP → weekly/monthly/overall/JEE/NEET/batch tabs show ranked lists with only name/level/XP/streak; a student with 0 XP in the period is absent from the weekly board (note explains).
9. **Notification**: Notifications → create (audience JEE, link `/tests`) → JEE student sees it in the inbox with unread badge; NEET student does not; schedule for tomorrow → hidden until then; mark all read → badge clears.
10. **Banner**: Banners → create (placement dashboard, audience NEET, link `/batches`) → NEET students see it on the dashboard, JEE students do not; click → navigates and increments `Clicks`.
11. **Feedback**: student sends "Video not playing" → admin replies + sets In Progress → student sees the reply at `/feedback` → admin sets Resolved.
12. **Analytics**: with the above data, Analytics shows real counts/charts; with no data it shows zeros/empty charts plus explanatory notes.
13. **Diagnostics**: all green when configured; without `YOUTUBE_API_KEY` YouTube shows "Not configured" with the setup hint; Firestore shows "optional / not configured".
14. **Legacy bridge**: `GET /api/sheets?action=tabs` with a valid ID token still returns the tab list; existing `Tests`/`Results` rows are untouched and the new columns were appended.

## Known limitations

- **Rate limiting is per Cloudflare isolate** (in-memory). Add a Cloudflare rate-limiting rule on `/api/*` for global protection.
- **Sheets as the transactional store**: concurrent writes to the same row can race (last write wins); the XP ledger's per-minute keys make double-crediting impossible, but heavy concurrent editing of the same admin record should be avoided. Moving transactional tabs to Firestore (documented) removes this.
- **Drag-and-drop reorder** (series/lectures) and a **free-form page builder** are not included; ordering and homepage composition are form-driven (see §7, §14).
- **Payments** for premium batches are not integrated; no price collection happens.
- **Firestore** is not wired (needs `FIREBASE_SERVICE_ACCOUNT_JSON` and rules deployment by the project owner).
- **Scheduled notifications** are delivered lazily (hidden until `SendAt` passes); there is no cron/queue worker.
- **Channel import by @handle** is not supported by the import (needs `/channel/UC…` URL), as stated in the UI.
- **Ranks** are intentionally withheld below 5 comparable attempts; percentiles are therefore only shown on well-attempted tests.
- **Browser end-to-end runs** of the acceptance list above were not possible in the build environment; everything else listed as ✅ is covered by `npm test`.
