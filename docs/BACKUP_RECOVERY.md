# TRXVERIFIED — Backup, Recovery & Continuity Runbook

**Last Updated:** 2026-12-08  
**Authoritative Data Store:** Supabase PostgreSQL (`public` schema + `auth.users`)  
**Policy Note (R3):** Zero Telegram, WhatsApp, or admin email alerts exist; all recovery checks and status inspections are performed via Supabase, Vercel, Apps Script, and the Admin Dashboard.

---

## 1. Recovery Objectives (RPO / RTO Targets)

| Component / Scenario | Target RPO (Max Data Loss) | Target RTO (Max Recovery Time) | Primary Recovery Mechanism |
|---|---|---|---|
| **Supabase PostgreSQL** | **<= 24h** (daily `pg_dump`) / **<= 5 min** (Supabase PITR enabled) | **<= 60 min** | Supabase PITR or `pg_restore` / `psql` dump restore |
| **Google Sheets Outage** | **0** (PostgreSQL never rolls back) | **<= 15 min** after Sheets API recovery | `sync_jobs` backoff + `/sync` (**Retry Failed / Pending Jobs** / `POST /api/sync/retry`) |
| **Apps Script Webhook Outage** | **0** (rows stay in `Form Responses`) | **<= 5–10 min** | Apps Script `retryPendingSubmissions` 5-min trigger + `Submission ID` idempotency |
| **Android Device Offline / Uninstalled** | **0** (Room DB persists locally; MFS portal retains history) | **<= 15 min** | WorkManager `SyncTransactionsWorker` + `/incoming` **Statement CSV Import** |
| **Credential Compromise** | **0** (fail-closed auth & immediate device toggle) | **<= 5 min** | Dashboard device disable, Vercel env var rotation, Apps Script Property update |

---

## 2. Supabase PostgreSQL Backup & Restore

### 2.1 Automated Backups & Point-in-Time Recovery (PITR)
- **Supabase Managed Backups:** Enable **Daily Backups** (Pro/Team) and **Point-in-Time Recovery (PITR)** in **Supabase Dashboard → Database → Backups** for production deployments holding live financial records.
- **Scheduled Logical Backup (`pg_dump`):** Regardless of plan tier, run a scheduled logical backup from a secure admin host or private CI runner (storing encrypted `.dump` archives in secure object storage):

```bash
# Export schema + data (custom compressed format) using the Supabase Direct Postgres URI
pg_dump "$SUPABASE_DB_URL" \
  --format=custom \
  --no-owner \
  --no-privileges \
  --schema=public \
  --file="trxverified-public-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

> **Important:** Back up `auth.users` (or use Supabase managed backups/PITR) alongside `public` because `public.admin_users.user_id` references `auth.users(id)`.

### 2.2 Restoration Procedure
1. **Pause external ingestion briefly** (optional if restoring into a fresh database; recommended if overwriting an existing DB):
   - Disable compromised/active triggers or set Vercel maintenance/env if needed, or restore into a clean Supabase project first.
2. **If restoring from Supabase PITR / Managed Backup:**
   - Open **Supabase Dashboard → Database → Backups**, select the target timestamp/snapshot before the incident, and click **Restore**.
3. **If restoring from a `pg_dump` archive into a fresh Supabase project:**
   - First apply `supabase/migrations/0001_init_enums_and_core_tables.sql`, `0002_indexes_constraints_triggers.sql`, and `0003_rls_policies.sql`.
   - Ensure corresponding `auth.users` accounts exist (or recreate admin users and remap `admin_users.user_id`).
   - Restore data:
     ```bash
     pg_restore "$SUPABASE_DB_URL" \
       --data-only \
       --single-transaction \
       --disable-triggers \
       --schema=public \
       "trxverified-public-YYYYMMDDTHHMMSSZ.dump"
     ```
4. **Post-Restore Integrity Checks:**
   - Verify row counts across `projects`, `payment_orders`, `payment_submissions`, `incoming_transactions`, `verification_records`, and `audit_logs`.
   - Re-run RLS and unique index checks (`uq_incoming_provider_account_trx`, `uq_single_verified_incoming_tx`).
   - Trigger `POST /api/sync/retry` from `/sync` to ensure Google Sheets reflects the restored authoritative PostgreSQL state.

---

## 3. Google Sheets Outage & Drift Recovery

### 3.1 How Outage Isolation Works
- **PostgreSQL is authoritative:** If Google Sheets API v4 returns `429`, `500`, `503`, or credential errors, `executeSyncJob` in `apps/web/src/lib/sheets/sync-engine.ts` **never** rolls back verified submissions, incoming transactions, or order totals.
- Instead:
  - The `sync_jobs` row transitions to `FAILED` with `retry_count` incremented, `last_error` captured, and `next_retry_at` scheduled via exponential backoff (`15s * 2^min(retry_count, 8)`, capped at 1 hour).
  - For submission syncs, `payment_submissions.synchronization_status` is set to `FAILED`.

### 3.2 Recovery Procedure
1. Resolve the root Sheets issue (transient Google outage, API quota, expired Service Account key, or spreadsheet sharing permission removed).
2. Verify `GET /api/health` shows `sheetsConfigured: true`.
3. Open **Sheets Sync** (`/sync`) in the Admin Dashboard as an `admin` or `reviewer` (or call `POST /api/sync/retry`).
4. Click **Retry Failed / Pending Jobs**:
   - All `FAILED` and `PENDING_SYNC` jobs execute idempotently.
   - `Form Responses` matches rows by `Submission ID` and updates only the 12 system-managed columns (preserving original Google Form columns).
   - `Incoming Transactions` upserts by `Event ID`.
   - `Verification Records` upserts by `Verification ID`.
   - `Summary` refreshes all 11 metrics from PostgreSQL totals.
5. **Inspect Reconciliation Drift:**
   - Reload `/sync` (which calls `GET /api/sync/status` → `inspectSheetReconciliation`).
   - Confirm `counts.failed === 0` and `reconciliation.mismatches` is empty (`[]`).
   - If a specific submission row was manually deleted from Google Sheets, calling `POST /api/admin/verifications/:id/resolve` with `{ "action": "RERUN_MATCH", "reason": "Re-sync missing sheet row" }` or running a submission sync re-appends its system keys cleanly.

### 3.3 Apps Script Outbound Outage (Google Form → Backend)
- If Vercel was unreachable when a user submitted the Google Form, `onFormSubmit` in `integrations/apps-script/Code.gs` still writes the immutable `Submission ID` and sets `Last Sync Status` to `FAILED: HTTP ...` or `PENDING_SYNC: ...`.
- The **5-minute time-driven trigger** (`retryPendingSubmissions`) automatically retries those rows. Because `POST /api/submissions` is idempotent on `submissionId`, retries never create duplicate database records.
- Operators can also run `retryPendingSubmissions()` manually from the Apps Script Editor if immediate catch-up is desired.

---

## 4. Android Offline Queue & Statement CSV Fallback

### 4.1 Local Room Outbox Recovery
- Every parsed payment notification on the Android device is persisted immediately in Room (`trxverified_receiver.db`, table `queued_transactions`) with `syncState = 'PENDING'` before any network call.
- `SyncTransactionsWorker` uses WorkManager with `NetworkType.CONNECTED` and exponential backoff starting at `30 seconds`.
- When connectivity returns:
  - WorkManager automatically drains `PENDING` and `FAILED` rows (batches of 50 ordered by `createdAtMs ASC`).
  - Operators can also tap **Retry / Sync Pending Queue** inside the Android app (`MainActivity`) and inspect per-event status in the on-screen sync log.
  - Because `POST /api/incoming-transactions` is idempotent on both `eventId` and `(provider, receiving_account_id, trx_id)`, repeated deliveries return `200 OK` without duplicating rows.

### 4.2 Phone Loss, App Crash, or Missing Notification Recovery (Statement CSV Fallback)
If a receiving phone is lost, powered off for an extended period, or a provider notification failed to arrive:
1. Export the official transaction history from the bKash / Nagad / Rocket / Bank merchant portal.
2. Format rows using the required CSV header:
   ```csv
   provider,trx_id,sender_number,amount,timestamp_iso,account_alias
   BKASH,BKA9X12MNO,01712345678,500.00,2026-12-08T14:24:30.000Z,Primary bKash
   ```
3. In the Admin Dashboard, open **Incoming Events** (`/incoming`) and paste the CSV into **Manual Statement CSV Import Fallback**, then click **Import Statement Rows** (`POST /api/admin/statement-import`, max 200 rows per batch).
4. Imported rows are recorded with `source_type = 'STATEMENT_IMPORT'` and immediately matched against `PENDING` / `NEEDS_REVIEW` submissions.
5. Optionally open `/review` or call `POST /api/matching/run` with `{ "mode": "SWEEP_PENDING" }` to sweep any remaining pending claims.

---

## 5. Credential Rotation Runbook

### 5.1 `APPS_SCRIPT_WEBHOOK_SECRET` Rotation
1. Generate a new 64-character hex secret:
   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```
2. Update `APPS_SCRIPT_WEBHOOK_SECRET` in **Vercel → Project Settings → Environment Variables** and trigger a production redeploy.
3. Immediately update `WEBHOOK_SECRET` in **Google Spreadsheet → Extensions → Apps Script → Project Settings → Script Properties**.
4. Submit a test row or wait for `retryPendingSubmissions` (5-min trigger) to verify `201`/`200` responses (any rows that failed during the brief swap window will show `FAILED: HTTP 401` in `Last Sync Status` and auto-recover on the next 5-minute `retryPendingSubmissions` run).

### 5.2 Compromised Android Device Revocation & Token Re-Issuance
> **Note:** Device tokens (`trxv_dev_...`) are shown only once at creation and stored as SHA-256 hashes (`token_hash`). To rotate a token, disable the old device record and register a new device ID.
1. **Immediate Revocation (RTO < 1 min):**
   - Open `/projects` in the Admin Dashboard (logged in as `admin`), locate the compromised device, and click **Active (Disable)** (`PATCH /api/admin/devices` `{ id, isActive: false }`).
   - All subsequent requests from that device immediately fail with `403 DEVICE_INACTIVE`.
2. **Inspect Recent Activity:**
   - Open `/incoming` and filter recent events; review `audit_logs` in Supabase if unauthorized submissions are suspected.
3. **Issue New Token:**
   - On `/projects`, register a replacement device entry (e.g., `DEV-PHONE-01-R2`) linked to the same `receiving_account_id`.
   - Copy the new `plainTextTokenOnce` (`trxv_dev_...`) into the authorized replacement phone's TRXVERIFIED Receiver app (`Device ID` + `Device Token` → **Save Device Config**).

### 5.3 Google Cloud Service Account Key Rotation
1. In **Google Cloud Console → IAM & Admin → Service Accounts**, select `trxverified-bot@...` → **Keys → Add Key → Create new key → JSON**.
2. Extract the new `private_key` (keeping `\n` escapes intact) and update `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` in **Vercel → Environment Variables**.
3. Redeploy Vercel and confirm `GET /api/health` returns `sheetsConfigured: true`.
4. Test a sync via `/sync` (**Retry Failed / Pending Jobs**).
5. Return to Google Cloud Console → **Keys** and **Delete** the old Service Account key.

### 5.4 Supabase `service_role` Key Rotation
1. In **Supabase Dashboard → Project Settings → API**, regenerate/rotate the `service_role` key (if compromised) or rotate the JWT secret during a planned maintenance window.
2. Update `SUPABASE_SERVICE_ROLE_KEY` (and `NEXT_PUBLIC_SUPABASE_ANON_KEY` if the JWT secret changed) in **Vercel → Environment Variables** and redeploy immediately.
3. Verify `GET /api/health` returns `supabaseConfigured: true` and test `/login` authentication.
4. Note: Rotating the Supabase JWT secret invalidates all active admin sessions; operators simply sign back in via `/login`.
