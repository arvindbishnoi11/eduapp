# Data model

## Storage strategy

- **Google Sheets** is the system of record for content and administration (batches, series, lectures, tests, questions, banners, notifications, codes, admins, settings) **and** currently also holds the transactional student data (students, watch sessions, XP ledger, attempts, enrollments, notes, bookmarks, feedback, audit logs).
- All access goes through `functions/_lib/repo.js` (`Repo`: `all, find, findBy, findOneBy, put, patch, remove, flush, getSetting*, ensureSchema`). Routes never call the Sheets API directly, which keeps the storage layer swappable (see *Firestore* below).
- Rules: one tab per collection, row 1 = headers, every record has a stable unique `ID` (never a row number), column lookup is by header name (reordering columns in the UI does not break the app), missing tabs/columns are created automatically, existing tabs/headers/rows are never overwritten or reordered. Writes are batched per request (`flush`).

## Tabs (23) and columns

- **Settings** (4): `ID`, `Key`, `Value`, `UpdatedAt` — key/value store for `xpRules`, `levels`, `achievements`, `featureFlags`, `homepage`, `announcements`, `levelUpSound`, `celebration`, `permissionPresets`.
- **Students** (23): `ID` (= Firebase uid), `Email`, `Name`, `Exam`, `Class`, `TargetYear`, `Language`, `DailyGoalMinutes`, `Goals`, `Status`, `Onboarded`, `CreatedAt`, `UpdatedAt`, `LastActiveDate`, `TotalXP`, `Level`, `Streak`, `StudyMinutes`, `CompletedLectures`, `TestsAttempted`, `BestScore`, `Achievements` (JSON array of ids), `Role`.
- **Admins** (11): `ID`, `Email`, `Name`, `Role`, `Status`, `Permissions` (JSON array or `ALL`), `Notes`, `CreatedBy`, `CreatedAt`, `UpdatedAt`, `LastLoginAt`. The Super Admin row is written by the server on first sign-in (`Role: super_admin`, `Permissions: ALL`).
- **AuditLogs** (9): `ID`, `At`, `ActorUid`, `ActorEmail`, `Action`, `TargetType`, `TargetId`, `Detail` (JSON), `IP`.
- **Batches** (19): `ID`, `Name`, `Description`, `Thumbnail`, `Banner`, `Exam`, `Class`, `TargetYear`, `Language`, `Teacher`, `StartDate`, `EndDate`, `Status` (draft|published|archived), `AccessType` (public|free|private|secret|invite|premium), `Price`, `Announcement`, `SortOrder`, `CreatedAt`, `UpdatedAt`.
- **Series** (16): `ID`, `Title`, `Description`, `Thumbnail`, `Banner`, `Teacher`, `Subject`, `Chapter`, `Topic`, `Exam`, `Class`, `BatchId`, `Status`, `SortOrder`, `CreatedAt`, `UpdatedAt`.
- **Lectures** (20): `ID`, `SeriesId`, `BatchId`, `Title`, `YouTubeId`, `URL`, `Description`, `Thumbnail`, `DurationSec`, `Teacher`, `Subject`, `Chapter`, `Number`, `Status`, `XPRate` (0 = platform default), `Resources`, `SortOrder`, `PublishedAt`, `CreatedAt`, `UpdatedAt`.
- **Tests** (22): legacy headers first — `Test Name`, `Subject`, `Start DateTime`, `End DateTime`, `Duration`, `Status`, `Description` — then `ID`, `Exam`, `Class`, `BatchId`, `Max Marks`, `Passing Marks`, `Negative Marking`, `Instructions`, `Difficulty`, `Access Code`, `Result At`, `Visibility`, `Total Questions`, `CreatedAt`, `UpdatedAt`.
- **Questions** (16): `ID`, `TestId`, `Number`, `Type`, `Text`, `Image`, `Options` (JSON), `Answer` (JSON), `Marks`, `NegativeMarks`, `Explanation`, `Difficulty`, `Subject`, `Chapter`, `Solution`, `CreatedAt`.
- **Attempts** (24): `ID`, `TestId`, `TestTitle`, `StudentUid`, `StudentEmail`, `StudentName`, `StartedAt`, `SubmittedAt`, `Score`, `MaxMarks`, `Percentage`, `Accuracy`, `Rank`, `Percentile`, `Correct`, `Incorrect`, `Unattempted`, `TimeSpentSec`, `SubjectSummary`, `ChapterSummary`, `Answers` (JSON), `Detail` (JSON, per-question grading), `Released`, `Status` (in-progress|submitted).
- **Results** (9): legacy headers first — `Email`, `Test Name`, `Date`, `Score`, `Total Marks`, `Percentage`, `Rank` — then `ID`, `AttemptId`. New submissions also write a row here so the legacy tab keeps working.
- **Banners** (22): `ID`, `Title`, `Subtitle`, `Image`, `MobileImage`, `CtaText`, `Destination`, `Placement`, `StartDate`, `EndDate`, `Priority`, `Audience`, `Exam`, `Class`, `BatchId`, `Active`, `NewTab`, `Impressions`, `Clicks`, `SortOrder`, `CreatedAt`, `UpdatedAt`.
- **Notifications** (17): `ID`, `Title`, `Message`, `Icon`, `Image`, `Link`, `Priority`, `Audience`, `Exam`, `Class`, `BatchId`, `StudentUid`, `SendAt`, `ExpiresAt`, `Status` (sent|scheduled|draft), `CreatedBy`, `CreatedAt`.
- **NotificationReads** (4): `ID`, `NotificationId`, `StudentUid`, `ReadAt`.
- **Feedback** (17): `ID`, `StudentUid`, `StudentEmail`, `StudentName`, `Category`, `Subject`, `Description`, `Screenshot`, `RelatedType`, `RelatedId`, `Priority`, `Status` (New|Under Review|In Progress|Resolved|Rejected), `AssignedTo`, `Reply`, `InternalNotes`, `CreatedAt`, `UpdatedAt`.
- **AccessCodes** (15): `ID`, `Code`, `BatchId`, `SeriesId`, `TestId`, `Campaign`, `MaxUses`, `UsedCount`, `OneTime`, `StudentUid` (restrict to one student), `ExpiresAt`, `Active`, `Notes`, `CreatedBy`, `CreatedAt`.
- **CodeRedemptions** (7): `ID`, `CodeId`, `Code`, `StudentUid`, `StudentEmail`, `BatchId`, `RedeemedAt`.
- **WatchSessions** (15): `ID`, `StudentUid`, `LectureId`, `SeriesId`, `BatchId`, `LastPositionSec`, `DurationSec`, `WatchedSeconds`, `RealSeconds`, `Completed`, `LastHeartbeatAt`, `LastIntervalEnd`, `DailyXp`, `Date`, `UpdatedAt`.
- **XpLedger** (9): `ID`, `StudentUid`, `LectureId`, `SessionId`, `Minutes`, `Seconds`, `XP`, `Date`, `At` — one row per credited minute-chunk; IDs are keyed by `lectureId:minute` so a minute can never be credited twice.
- **Enrollments** (6): `ID`, `StudentUid`, `BatchId`, `Source` (code|invite|manual), `Code`, `EnrolledAt`.
- **Bookmarks** (4): `ID`, `StudentUid`, `LectureId`, `CreatedAt`.
- **Notes** (5): `ID`, `StudentUid`, `LectureId`, `Notes`, `UpdatedAt`.
- **Announcements** (7): `ID`, `BatchId`, `Title`, `Body`, `Pinned`, `CreatedBy`, `CreatedAt`.

Legacy tabs from the original project (`JEE`, `NEET`, `Class 11`, `Class 12`) are not used by the new app and are left as they were.

### Mapping to the recommended tab list

| Recommended | Where it lives |
|---|---|
| Settings, Batches, Series, Lectures, Tests, Questions, Results, Banners, Notifications, Feedback, AccessCodes, Admins, Announcements | same-named tabs |
| Permissions | `Admins.Permissions` (per admin) + `Settings[permissionPresets]` (custom presets) + the built-in catalogue in `functions/_lib/rbac.js` |
| Resources | `Lectures.Resources` (per-lecture resource links) |

## Firestore (realtime/transactional data) — status and path

The master plan split storage into *Sheets for content/admin data* and *Firestore for realtime/transactional data*. The repository layer was written so that split is a configuration change, not a rewrite: implement a `FirestoreRepo` with the same `Repo` interface for the transactional tabs (`Students`, `WatchSessions`, `XpLedger`, `Attempts`, `Enrollments`, `Notes`, `Bookmarks`, `NotificationReads`, `CodeRedemptions`) and select it in `functions/_lib/context.js`.

**Not enabled in this delivery** because it requires a Firebase Admin service account (`FIREBASE_SERVICE_ACCOUNT_JSON`) and security rules that must be deployed to the Firebase project by its owner. The diagnostics page reports Firestore as *optional / not configured* rather than pretending. Proposed collections mirror the tab names above (`users`, `userProgress`, `watchSessions`, `xpTransactions`, `userAchievements`, `enrollments`, `testAttempts`, `userNotifications`, `adminAuditLogs`, `adminRoles`, `feedbackReplies`), with these rules:

```
match /users/{uid}            { allow read: if request.auth != null && request.auth.uid == uid; allow write: if false; } // writes only via the Functions (Admin SDK)
match /watchSessions/{id}     { allow read, write: if false; }
match /xpTransactions/{id}    { allow read, write: if false; }
match /testAttempts/{id}      { allow read: if request.auth != null && resource.data.studentUid == request.auth.uid; allow write: if false; }
match /userNotifications/{id} { allow read: if request.auth != null && resource.data.studentUid == request.auth.uid; allow write: if false; }
match /adminAuditLogs/{id}    { allow read, write: if false; }
match /adminRoles/{id}        { allow read, write: if false; }
match /feedbackReplies/{id}   { allow read: if request.auth != null && resource.data.studentUid == request.auth.uid; allow write: if false; }
```

All browser traffic keeps going through Pages Functions (the only holder of the service account), so direct client access to Firestore stays denied.

## Identity and privacy

- Student rows are keyed by the Firebase uid. Leaderboards and public endpoints expose only `name, level, xp, streak, exam` (`publicStudent`); e-mail, goals, notes and feedback of other students are never serialised to students.
- `students.progress`/`students.results` permissions gate the admin detail views; the audit log records who viewed/changed what.
