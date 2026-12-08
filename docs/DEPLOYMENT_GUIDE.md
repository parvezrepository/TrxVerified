# TRXVERIFIED — Production Deployment Guide

**Last Updated:** 2026-12-08  
**Scope:** End-to-end production provisioning and verification for Supabase PostgreSQL, Google Cloud Sheets API v4, Vercel Next.js monorepo (`apps/web`), Google Forms + Apps Script (`integrations/apps-script`), and the Android Notification Receiver APK (`apps/android`).

> **Prohibited Notification Channels Policy (R3):**  
> TRXVERIFIED permits **zero** Telegram bots, WhatsApp alerts, SMS gateways, or admin email/SMTP alert notifications in code, environment variables, dependencies, or deployment configuration. All operator monitoring, discrepancy review, and synchronization retries occur exclusively inside the authenticated Admin Dashboard.

---

## 1. Prerequisites & Secrets Inventory

Before deploying, ensure you have:
- **Supabase account & project** (PostgreSQL 15+, Supabase Auth enabled)
- **Supabase CLI** (`npx supabase --version`, verified on `3.5.0`) or access to the Supabase SQL Editor
- **Google Cloud Platform (GCP) project** with billing/API access for Google Sheets API v4
- **Google Form** linked to a dedicated **Google Spreadsheet**
- **Vercel account** connected to this Git repository
- **Node.js `22+`** (verified on `24.13.0`) and **npm `11+`** for local builds/checks
- **JDK `17+`**, **Android SDK `35`**, and **Gradle `9.7.1`** for building the Android receiver APK
- Dedicated **Android receiving phone** (Android 8.0 / API 26+) running the payment apps (bKash, Nagad, Rocket, or Bank apps)

### Production Secrets to Generate
Generate a strong random webhook secret (at least 16 characters; 64 hex characters recommended):

```powershell
# Using Node.js (cross-platform)
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep this secret ready for both Vercel (`APPS_SCRIPT_WEBHOOK_SECRET`) and Google Apps Script (`WEBHOOK_SECRET`).

---

## 2. Supabase Project Setup, Migrations, Admin Users & RLS Verification

### 2.1 Create Project & Configure Auth Redirects
1. Create a new production project in [Supabase](https://supabase.com/dashboard).
2. Under **Authentication → URL Configuration**:
   - Set **Site URL** to your production Vercel URL (e.g., `https://trxverified.vercel.app`).
   - Add `https://trxverified.vercel.app/login` (and any custom domain `/login` URL) to **Redirect URLs**.
   - Local development config lives in `supabase/config.toml` (`site_url = "http://localhost:3000"`, `additional_redirect_urls = ["http://localhost:3000/login"]`).
3. Collect from **Project Settings → API**:
   - `NEXT_PUBLIC_SUPABASE_URL` (Project URL)
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (`anon` public key)
   - `SUPABASE_SERVICE_ROLE_KEY` (`service_role` secret key — **server-only, never expose with `NEXT_PUBLIC_`**)

### 2.2 Apply Authoritative Migrations (`0001`–`0003`)
Apply the migrations in order from `supabase/migrations/`:
1. `0001_init_enums_and_core_tables.sql` — Creates `verification_status`, `order_payment_status`, and `sync_status` enums plus all 10 tables (`projects`, `receiving_accounts`, `receiving_devices`, `admin_users`, `payment_orders`, `payment_submissions`, `incoming_transactions`, `verification_records`, `audit_logs`, `sync_jobs`).
2. `0002_indexes_constraints_triggers.sql` — Creates `uq_incoming_provider_account_trx`, `uq_single_verified_incoming_tx`, query indexes, and `set_updated_at_timestamp()` triggers.
3. `0003_rls_policies.sql` — Enables Row Level Security (`ENABLE ROW LEVEL SECURITY`) on all 10 tables, defines `is_active_admin_user()` and `is_admin_or_reviewer()`, and enforces append-only `audit_logs`.

**Option A — Supabase CLI (Recommended):**
```powershell
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

**Option B — Supabase SQL Editor:**
Execute the contents of `0001_init_enums_and_core_tables.sql`, `0002_indexes_constraints_triggers.sql`, and `0003_rls_policies.sql` sequentially in the Supabase Dashboard SQL Editor.

> **Production Note on `supabase/seed.sql`:** `supabase/seed.sql` contains non-production sample rows (`UNIV_FEST_2026`, `GENERAL_SERVICE`, and a sample `****0001` bKash account). Do **not** blindly run sample seed data in production unless you want those starter project records; instead, create real projects and masked receiving accounts via the Admin Dashboard (`/projects`).

### 2.3 Create the Initial Admin User
`admin_users` references `auth.users(id)` via `user_id` and enforces `role IN ('admin', 'reviewer', 'viewer')`:
1. In **Supabase Dashboard → Authentication → Users → Add user**, create the primary administrator account (email + strong password, auto-confirm email enabled).
2. Copy the created user's UUID (`id`).
3. In **SQL Editor**, insert the matching `admin_users` record:
   ```sql
   INSERT INTO public.admin_users (user_id, email, role, full_name, is_active)
   VALUES (
     '<AUTH_USER_UUID>',
     'admin@your-organization.org',
     'admin',
     'Primary Administrator',
     TRUE
   );
   ```
4. Repeat for any additional operators using `'admin'`, `'reviewer'`, or `'viewer'` as needed.

### 2.4 Verify RLS & Critical Constraints
Run this sanity check in **Supabase SQL Editor** before opening traffic:
```sql
-- 1. Confirm RLS is enabled on all 10 tables
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Confirm partial unique indexes exist
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN ('uq_incoming_provider_account_trx', 'uq_single_verified_incoming_tx');

-- 3. Confirm audit_logs has only SELECT and INSERT RLS policies (no UPDATE/DELETE)
SELECT policyname, cmd
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'audit_logs';
```
Expected result: `rowsecurity = true` for all 10 tables, both partial unique indexes present, and `audit_logs` policies strictly limited to `SELECT` and `INSERT`.

---

## 3. Google Cloud Service Account & Sheets API v4 Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a GCP project.
2. Navigate to **APIs & Services → Library**, search for **Google Sheets API**, and click **Enable**.
3. Navigate to **IAM & Admin → Service Accounts → Create Service Account**:
   - Name: e.g., `trxverified-bot`
   - Note the generated email: `trxverified-bot@<your-gcp-project>.iam.gserviceaccount.com` (`GOOGLE_SERVICE_ACCOUNT_EMAIL`).
4. Open the created Service Account → **Keys → Add Key → Create new key → JSON** and download the key file securely.
   - Extract `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL`.
   - Extract `private_key` → `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`.
   - **Private key escaping:** When pasting into Vercel or `.env`, preserve `\n` escape sequences (e.g., `"-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----\n"`). `GoogleSheetsGateway` in `apps/web/src/lib/sheets/gateway.ts` automatically converts literal `\n` into newlines via `privateKeyPem.replace(/\\n/g, '\n')`.
5. Open your target **Google Spreadsheet** (linked to your Google Form):
   - Copy the Spreadsheet ID from the URL (`https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`) → `GOOGLE_SHEETS_SPREADSHEET_ID`.
   - Click **Share** and grant **Editor** access to `GOOGLE_SERVICE_ACCOUNT_EMAIL`.
6. Store the downloaded JSON key in a secure password/secrets vault and delete local plaintext copies.

---

## 4. Vercel Monorepo Deployment & Health Verification

### 4.1 Vercel Project Configuration
The Next.js application lives in `apps/web` and depends on workspace package `@trxverified/shared` (`packages/shared`). `apps/web/vercel.json` configures Vercel to build the monorepo root before running `next build`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "nextjs",
  "installCommand": "cd ../.. && npm ci",
  "buildCommand": "cd ../.. && npm run build",
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" }
      ]
    }
  ]
}
```

In Vercel Dashboard:
1. Import the Git repository.
2. Set **Root Directory** to `apps/web` (Vercel will automatically read `apps/web/vercel.json` and execute `cd ../.. && npm ci` followed by `cd ../.. && npm run build`, compiling `@trxverified/shared/dist` prior to `next build`).
3. Set **Node.js Version** to `22.x` (or `20.x`+).

### 4.2 Production Environment Variables
Using `apps/web/.env.production.example` as the exact template, configure the following variables in **Vercel Project Settings → Environment Variables** (for Production, and Preview if needed):

| Variable | Visibility | Description |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client + Server | Supabase Project URL (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client + Server | Supabase `anon` key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Supabase privileged `service_role` key |
| `APPS_SCRIPT_WEBHOOK_SECRET` | **Server-only** | HMAC-SHA256 secret (min 16 chars; 64 hex chars recommended) |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | **Server-only** | Optional default/fallback Google Spreadsheet ID |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | **Server-only** | GCP Service Account email |
| `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | **Server-only** | GCP Service Account PEM private key (`\n` escaped) |
| `MATCHING_TIME_WINDOW_HOURS` | **Server-only** | Optional matching window in hours (positive integer; default `72`) |
| `CRON_SECRET` | **Server-only** | Bearer secret (min 16 chars) authenticating Vercel Cron `GET /api/cron/sync-retry` |

> **Security Check:** Never prefix `SUPABASE_SERVICE_ROLE_KEY`, `APPS_SCRIPT_WEBHOOK_SECRET`, or `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` with `NEXT_PUBLIC_`. Confirm zero prohibited notification variables (Telegram/WhatsApp/SMTP/email) exist.

### 4.3 Deploy & Verify `GET /api/health`
Trigger a production deployment, then verify the public health endpoint:

```powershell
Invoke-RestMethod -Uri "https://<your-vercel-domain>/api/health" -Method Get | ConvertTo-Json -Depth 5
```

Expected `200 OK` response:
```json
{
  "success": true,
  "data": {
    "status": "ok",
    "service": "trxverified-web",
    "supabaseConfigured": true,
    "sheetsConfigured": true,
    "matchingWindowHours": 72
  },
  "error": null,
  "meta": {
    "requestId": "req_...",
    "timestamp": "..."
  }
}
```
If `supabaseConfigured` or `sheetsConfigured` is `false`, inspect the missing Vercel environment variables and redeploy.

---

## 5. Google Form, Google Sheets & Apps Script Setup

1. Create your **Google Form** collecting payer details (recommended fields recognized by `integrations/apps-script/Code.gs`):
   - `Full Name` (or `Name`)
   - `Gmail Address` (or `Email Address` / `Email`)
   - `Phone Number` (or `Phone`)
   - `Student ID / Customer ID` (or `Student ID` / `Customer ID`)
   - `Payment Purpose / Project` (or `Project Code` / `Project`)
   - `Order Reference` (optional, or `Order ID`)
   - `Payment Method` (or `Provider` — e.g., `bKash`, `Nagad`, `Rocket`, `Bank Transfer`)
   - `Transaction ID (TRX ID)` (or `Transaction ID` / `TRX ID`)
   - `Submitted Amount` (or `Amount`)
   - `Sender Number` (or `Sender Phone`)
   - `Receiving Account` (or `Receiver Account`)
   - `Payment Screenshot` (optional)
2. Link the Google Form to your target **Google Spreadsheet** (from Section 3).
3. In the Spreadsheet, open **Extensions → Apps Script**.
4. Create/replace the script files with the exact contents from `integrations/apps-script/`:
   - `SheetManager.gs`
   - `ApiClient.gs`
   - `Code.gs`
5. Open **Project Settings → Script Properties** and add:
   - `BACKEND_URL`: `https://<your-vercel-domain>` (no trailing slash)
   - `WEBHOOK_SECRET`: Exact value of `APPS_SCRIPT_WEBHOOK_SECRET`
   - `DEFAULT_PROJECT_CODE`: Default active project code in TRXVERIFIED (e.g., `GENERAL_SERVICE` or `UNIV_FEST_2026`)
6. In the Apps Script editor, select `setupSpreadsheetStructure` and click **Run** once (authorize permissions when prompted). Verify that all 4 tabs now exist:
   - `Form Responses` (preserves all Google Form columns + appends the 12 system-managed columns: `Submission ID`, `Verification Status`, `Verified Amount`, `Actual Sender Number`, `Actual Transaction ID`, `Actual Receiving Account`, `Verification Method`, `Verification Reason`, `Verified At`, `Payment Status`, `Due Amount`, `Last Sync Status`)
   - `Incoming Transactions` (10 headers)
   - `Verification Records` (11 headers)
   - `Summary` (`Metric`, `Value`, `Last Updated` with 11 metric rows)
7. Open **Triggers** (clock icon) → **Add Trigger**:
   - **Primary ingestion trigger:** Function `onFormSubmit`, Deployment `Head`, Event source `From spreadsheet`, Event type `On form submit`.
   - **Retry worker trigger:** Function `retryPendingSubmissions`, Deployment `Head`, Event source `Time-driven`, Type `Minutes timer`, Interval `Every 5 minutes`.

### 5.1 Adding Additional Google Forms & Spreadsheets (Multi-Project)
TRXVERIFIED routes writebacks dynamically using each submission's `google_sheet_id` and `google_sheet_tab`:
1. Create your new **Project** in the Admin Dashboard (`/projects`, e.g., `TSHIRT_2026`).
2. Create the new **Google Form** and link it to a new **Google Spreadsheet** (or a new tab in an existing Spreadsheet).
3. **Share** the new Spreadsheet (Editor) with your existing `GOOGLE_SERVICE_ACCOUNT_EMAIL` (no new GCP Service Account or `.env` changes required).
4. Copy `SheetManager.gs`, `ApiClient.gs`, and `Code.gs` into the new Spreadsheet's **Extensions → Apps Script**, set `BACKEND_URL`, `WEBHOOK_SECRET`, and `DEFAULT_PROJECT_CODE` (`TSHIRT_2026`), run `setupSpreadsheetStructure()`, and add the `onFormSubmit` + `retryPendingSubmissions` triggers.

---

## 6. Android APK Build, Signing, Device Registration & Setup

### 6.1 Create a Release Keystore (First-Time Setup)
Never commit keystores or `keystore.properties` to Git. Generate an Android release keystore on a secure machine:
```powershell
keytool -genkeypair -v `
  -keystore "$env:USERPROFILE\trxverified-release.jks" `
  -alias trxverified_release `
  -keyalg RSA -keysize 2048 -validity 10000
```
Back up the `.jks` file and passwords in your organization's password vault.

### 6.2 Build & Sign the Release APK
`apps/android/app/build.gradle.kts` enables R8 minification (`isMinifyEnabled = true` with `proguard-rules.pro`) and reads optional signing configuration from either environment variables (`TRXVERIFIED_KEYSTORE_*`) or `apps/android/keystore.properties`.

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"

# Optional release signing credentials (if omitted, builds an unsigned release APK)
$env:TRXVERIFIED_KEYSTORE_PATH = "$env:USERPROFILE\trxverified-release.jks"
$env:TRXVERIFIED_KEYSTORE_PASSWORD = "<store-password>"
$env:TRXVERIFIED_KEY_ALIAS = "trxverified_release"
$env:TRXVERIFIED_KEY_PASSWORD = "<key-password>"

Set-Location "apps/android"
# Use Gradle 9.7.1 (or your installed Gradle 9.7.1 path)
gradle :app:assembleRelease --console=plain
```
Signed APK output: `apps/android/app/build/outputs/apk/release/app-release.apk`.

### 6.3 Register Device in Admin Dashboard & Install on Receiving Phone
1. Sign in to `https://<your-vercel-domain>/login` as an `admin` user.
2. Open **Projects & Devices** (`/projects`):
   - Create your active **Projects** (e.g., `UNIV_FEST_2026`).
   - Create masked **Receiving Accounts** (e.g., `BKASH`, alias `Primary bKash`, masked ID `****5678` — never enter PINs or passwords).
   - Under **Authorized Android Receiving Devices**, enter a `Device ID` (e.g., `DEV-PHONE-01`), `Device Name`, select the default Receiving Account, and click **Register Device**.
   - **Copy the `plainTextTokenOnce` (`trxv_dev_...`) immediately** — it is hashed with SHA-256 (`token_hash`) and never displayed again.
3. Install `app-release.apk` on the receiving Android phone (`adb install -r app-release.apk` or direct APK transfer).
4. Open the **TRXVERIFIED Receiver** app on the phone:
   - Tap **Configure Notification Access** and enable **TRXVERIFIED Payment Listener** in Android Settings.
   - Enter **Backend URL** (`https://<your-vercel-domain>` — `http://` is rejected by `MainActivity` and `BackendApiClient`), **Device ID**, and **Device Token** (`trxv_dev_...`), then tap **Save Device Config** (saved in Android Keystore `EncryptedSharedPreferences`).
   - Enable the provider checkboxes (`bKash`, `Nagad`, `Rocket (DBBL)`, `Bank Transfer`) matching the apps installed on that phone.
   - Confirm status shows `Notification Access: GRANTED` and `Device Credentials: CONFIGURED (HTTPS)`.
   - Disable battery optimization for the receiver app on the phone so Android does not kill `PaymentNotificationListenerService` or `SyncTransactionsWorker` in the background.

---

## 7. Post-Deployment Smoke Verification Checklist

Complete every check below before announcing go-live:

- [ ] **Health Endpoint:** `GET https://<domain>/api/health` returns `200` with `supabaseConfigured: true` and `sheetsConfigured: true`.
- [ ] **Auth Guard:** Unauthenticated browser visit to `/` redirects (`307`) to `/login`; unauthenticated `GET /api/submissions` returns `401 UNAUTHORIZED` JSON.
- [ ] **Admin Login & RBAC:** Primary admin signs in via `/login` and loads `/`, `/projects`, `/submissions`, `/incoming`, `/review`, `/orders`, `/reports`, and `/sync`.
- [ ] **Protected Headers:** Confirm Vercel serves `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin`.
- [ ] **Database RLS & Constraints:** Confirm all 10 tables have `rowsecurity = true` and `uq_incoming_provider_account_trx` + `uq_single_verified_incoming_tx` exist.
- [ ] **Google Form → Backend → Sheets E2E:** Submit a test Google Form entry (`10.00` BDT) → verify `Submission ID` is populated on `Form Responses`, `Last Sync Status` becomes `SYNCED`, and the submission appears in `/submissions` as `PENDING`.
- [ ] **Android Receiver → Matching Engine → 4-Tab Sync:** Trigger a matching `10.00` BDT incoming notification (or send a synthetic test payment) → verify `/submissions` transitions to `VERIFIED`, `/incoming` shows `VERIFIED`, `Verification Records` & `Summary` tabs update, and `/sync` reports `0` mismatches.
- [ ] **R3 Policy Verification:** Confirm zero Telegram bots, WhatsApp webhooks/SDKs, or admin email/SMTP/alert configs exist anywhere in Vercel env vars, Supabase functions, Apps Script, or repository code:
  ```bash
  grep -RInE 'telegram|whatsapp|nodemailer|resend|sendgrid|smtp|twilio' apps packages supabase integrations
  ```
  *(Expected: zero matches.)*
