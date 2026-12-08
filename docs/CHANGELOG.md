# Changelog

All notable changes to **TRXVERIFIED** will be documented in this file.

## [1.2.0] - 2026-12-09 (Dashboard UX & Vercel Cron Auto-Retry)
### Added
- **Manual Review Unmatched Linking (`apps/web/src/app/(dashboard)/review/page.tsx`):** Added an `UNMATCHED` incoming transaction selector and optional verified amount override input to fix user TRX ID typos in one click.
- **Vercel Cron Scheduled Sync Retry (`GET /api/cron/sync-retry`, `apps/web/vercel.json`, `.env.production.example`):** Runs `runPendingMatchingSweep` and `retryPendingSyncJobs` on schedule (`0 0 * * *` daily for Vercel Hobby compatibility; configurable to `*/5 * * * *` on Pro), protected by constant-time `CRON_SECRET` Bearer auth (`apps/web/tests/integration/cron-sync-retry.test.ts`).
- **Dashboard Pagination & Error Feedback:** Added `Previous` / `Next` pagination controls to `/submissions` and `/incoming`, and API error/success alert banners to `/projects`.

## [1.1.1] - 2026-12-09 (Bug Fixes & Regression Coverage)
### Fixed
- **Android Queue & Worker (`AppDatabase.kt`, `SyncTransactionsWorker.kt`, `ParsedTransaction.kt`, `MainActivity.kt`):** Separated `PERMANENT_FAILED` from retryable `FAILED` so `400`/`401`/`403` responses are excluded from `getPendingBatch()` until manual re-queue (`requeuePermanentFailed`), and stopped `markSynced()` from incrementing `retryCount`.
- **Android Listener Threading (`PaymentNotificationListenerService.kt`, `NotificationParser.kt`):** Added `supportsPackage()` pre-filter and moved `DeviceConfigStore` (Keystore / `EncryptedSharedPreferences`) initialization off the main/binder thread into `Dispatchers.IO`.
- **Manual Review Linking (`manual-review-service.ts`):** When resolving by `payment_submissions.id` without an explicit `incomingTransactionId`, falls back to `getLatestVerificationBySubmission()` so actual `received_amount`, `incoming_transactions.match_status`, and single-use conflict checks are preserved.
- **Order & Sync Pagination (`repository.ts`, `pagination.ts`, `order-totals.ts`, `sync-engine.ts`, `dashboard-service.ts`):** Added `listSubmissionsByOrderId()` and `fetchAllSubmissions()` / `fetchAllIncomingTransactions()` so calculations never truncate at 500/1000/5000 rows.

## [1.1.0] - 2026-12-09 (Multi-Form & Multi-Spreadsheet Routing)
### Added
- Dynamic per-submission Google Spreadsheet and Tab writeback routing (`google_sheet_id`, `google_sheet_tab`) via `createConfiguredSheetsResolver()` and `MultiMemorySheetsGatewayRegistry`.
- Per-spreadsheet scoped `Summary` metrics and multi-sheet `inspectSheetReconciliation()` drift checks.
- Apps Script multi-tab scanning in `Code.gs` (`retryPendingSubmissions`) and `SheetManager.gs` (`getFormResponseSheets_`) supporting default Google Form tabs like `'Form Responses 1'`.
- Dashboard `/submissions` drawer sheet provenance display and `/sync` per-spreadsheet mismatch breakdown.
- Multi-spreadsheet automated test suite (`apps/web/tests/unit/multi-sheet-sync.test.ts`).

## [1.0.0] - 2026-12-08 (Phases 7–8: E2E Verification, Production Deployment & Operational Docs)
### Added
- **Phase 7 Automated Verification Suites (`88/88` cross-platform tests passing):**
  - `apps/web/tests/e2e/trxverified-e2e.test.ts` (`vitest.e2e.config.ts`): All **20/20** mandatory end-to-end scenarios (`E2E-01` through `E2E-20`) executing real Next.js App Router route handlers with HMAC-SHA256 signatures, device Bearer tokens, PostgreSQL constraint parity, and 4-tab Sheets sync/retry.
  - Integration & Contract Suites: `db-schema-contracts.test.ts` (**8** tests), `security-auth.test.ts` (**9** tests), `dashboard-ui.test.ts` (**4** tests), and `gate2-regressions.test.ts` (**2** tests verifying `BUG-01` and `BUG-02`), joining the 6 existing web unit suites (**20** tests; **43/43** web unit+integration across 10 files) and `@trxverified/shared` (**6/6** tests).
  - Post-Build Live HTTP Smoke (`apps/web/tests/smoke/http-smoke.test.ts`, `vitest.smoke.config.ts`): **5/5** checks passing against live `next start`.
  - Android Instrumentation Suite (`apps/android/app/src/androidTest/java/com/trxverified/receiver/`): **8/8** tests passing on `Pixel_7` AVD (API 36 / Android 16) across `DeviceConfigAndUiTest.kt` (2), `RoomQueueDaoTest.kt` (3), and `RuntimeParserAndClientTest.kt` (3), alongside **6/6** JUnit unit tests (`NotificationParserTest.kt`) and clean `:app:assembleDebug` + `:app:assembleRelease` (R8/ProGuard) builds.
- **Phase 8 Production Deployment & CI Artifacts:**
  - `apps/web/vercel.json` (monorepo `installCommand: "cd ../.. && npm ci"`, `buildCommand: "cd ../.. && npm run build"`, and security response headers), `apps/web/.env.production.example`, `GET /api/health`, `apps/web/.eslintrc.json`, `.github/workflows/ci.yml`, root `verify:all` script, and optional Android release keystore signing (`TRXVERIFIED_KEYSTORE_*` / `keystore.properties`).
- **Phase 8 Operational Documentation:**
  - `docs/DEPLOYMENT_GUIDE.md`, `docs/ADMIN_USER_GUIDE.md`, and `docs/BACKUP_RECOVERY.md`.
  - Updated `docs/DEVELOPMENT_STATUS.md` and `docs/CHANGELOG.md` for Phases 0–8 completion with verified R3 zero-prohibited-alert-channel compliance.

### Fixed
- `apps/web/src/lib/services/manual-review-service.ts` (`BUG-01`): Rejecting a `DUPLICATE` submission no longer downgrades an already-`VERIFIED` incoming transaction.
- `.github/workflows/ci.yml` (`BUG-02`): Updated `r3-policy-check` grep command to exclude R3 test regex files and build/cache directories.
- `apps/web/src/lib/auth/supabase.ts`: Hardened `getAuthenticatedAdmin()` with fail-closed `try/catch` handling on malformed or unreachable Supabase URLs.
- `apps/web/src/lib/sheets/sync-engine.ts` (`executeSyncJob`): Updated reverse-arrival `SUBMISSION` syncs so matching `Incoming Transactions` sheet rows also transition from `UNMATCHED` to `VERIFIED` without creating duplicate rows.
- `apps/web/src/lib/db/in-memory-repository.ts`: Preserved newest-first ordering on same-millisecond ties in descending timestamp sorts.
- `apps/web/src/middleware.ts`: Added `/api/health` to `PUBLIC_PATHS`, preserved JSON `401`/`503` responses on unauthenticated `/api/*` routes when Supabase env vars are absent, and added `try/catch` fail-closed handling around `supabase.auth.getUser()`.

## [0.6.0] - 2026-12-08 (Phase 6: Admin Dashboard)
### Added
- Protected Next.js App Router dashboard (`/`, `/submissions`, `/incoming`, `/review`, `/orders`, `/projects`, `/reports`, `/sync`) with `DashboardShell` and `StatusBadge`.
- Admin REST endpoints for dashboard summary, manual verification resolution (`/api/admin/verifications/[id]/resolve`), statement CSV import (`/api/admin/statement-import`), projects, masked receiving accounts, Android devices (one-time Bearer token issuance), payment orders, and CSV/XLSX report exports (`/api/admin/reports/export`).
- Unit tests (`apps/web/tests/unit/dashboard-manual-review.test.ts`).

## [0.5.0] - 2026-12-08 (Phase 5: Google Sheets Writeback & Reconciliation)
### Added
- `GoogleSheetsGateway` (Sheets API v4) and `InMemorySheetsGateway` (`apps/web/src/lib/sheets/gateway.ts`).
- 4-tab non-destructive sync engine (`apps/web/src/lib/sheets/sync-engine.ts`) with dynamic header resolution, `sync_jobs` exponential backoff on outage, `GET /api/sync/status`, `POST /api/sync/retry`, and DB-vs-Sheets drift inspection.
- Unit tests (`apps/web/tests/unit/sheets-sync.test.ts`).

## [0.4.0] - 2026-12-08 (Phase 4: Transaction Matching Engine)
### Added
- Deterministic Matching Engine (`apps/web/src/lib/matching/engine.ts`) and order recalculation (`apps/web/src/lib/matching/order-totals.ts`) handling exact matches, reverse arrival order, pending retention, amount/sender/receiver mismatches, 72h timestamp window, duplicate claims, and single-use verified transaction enforcement.
- `POST /api/matching/run` and `GET /api/verifications`.
- Unit tests (`apps/web/tests/unit/matching-engine.test.ts`).

## [0.3.0] - 2026-12-08 (Phase 3: Android Notification Receiver)
### Added
- Kotlin Android Receiver (`apps/android/`) using `BIND_NOTIFICATION_LISTENER_SERVICE` (`PaymentNotificationListenerService`), `SensitiveMessageGuard`, parsers (`BkashNotificationParser`, `NagadNotificationParser`, `RocketNotificationParser`, `BankNotificationParser`, `StatementCsvParser`), `NotificationNormalizer`, Room offline queue (`AppDatabase`), Keystore `EncryptedSharedPreferences` (`DeviceConfigStore`), HTTPS-only `BackendApiClient`, and WorkManager `SyncTransactionsWorker`.
- Backend `POST /api/incoming-transactions` and `GET /api/incoming-transactions` with device Bearer token + `X-Device-Id` auth and dual idempotency.
- Android and backend incoming unit tests (`NotificationParserTest.kt`, `apps/web/tests/unit/incoming-service.test.ts`).

## [0.2.0] - 2026-12-08 (Phase 2: Google Form & Apps Script Integration)
### Added
- Google Apps Script integration (`integrations/apps-script/`) with installable `onFormSubmit` trigger, `LockService`, dynamic header lookup, 4-tab setup, and retry worker.
- Backend `POST /api/submissions` and `GET /api/submissions` endpoints with HMAC verification, normalization, and idempotent upsert.
- Phase 2 unit tests (`apps/web/tests/unit/submission-service.test.ts`).

## [0.1.0] - 2026-12-08 (Phase 1: Foundation & Database)
### Added
- Root npm workspace configuration (`package.json`, `tsconfig.base.json`).
- `@trxverified/shared` package with canonical enums, database types, Zod API schemas, and normalizers.
- Authoritative Supabase PostgreSQL migrations (`0001`–`0003`) with null-safe unique indexes, single-use verified transaction lock, `updated_at` triggers, and strict RLS policies.
- Next.js web workspace (`apps/web`) with Tailwind CSS v4, Supabase SSR auth, `/login`, HMAC & device token security utilities, and `SupabaseRepository` / `InMemoryRepository`.

## [0.0.1] - 2026-12-08 (Phase 0: Audit & Architecture)
### Added
- Completed Phase 0 repository and toolchain audit.
- Initialized Git repository and `.gitignore`.
- Created living architecture, database schema, API contracts, and development status documentation in `docs/`.
