# TRXVERIFIED — Admin Dashboard User Guide

**Last Updated:** 2026-12-08  
**Target Users:** Operations Administrators (`admin`), Payment Reviewers (`reviewer`), and Read-Only Auditors (`viewer`).

> **Alert & Monitoring Policy (R3):**  
> TRXVERIFIED does **not** send Telegram, WhatsApp, or admin email alerts. All queue monitoring, discrepancy investigation, manual resolution, and Google Sheets sync recovery happen directly inside the Admin Dashboard.

---

## 1. Signing In (`/login`) & Session Management

1. Navigate to `https://<your-trxverified-domain>/login`.
2. Enter your authorized Supabase **Email Address** and **Password**, then click **Sign In**.
3. Unauthenticated visits to any dashboard page (`/`, `/submissions`, `/incoming`, `/review`, `/orders`, `/projects`, `/reports`, `/sync`) automatically redirect to `/login`.
4. Once authenticated, the left sidebar displays your **email**, **active role** (`admin`, `reviewer`, or `viewer`), a **Light/Dark** theme toggle in the top bar, and a **Sign Out** button at the bottom of the sidebar.
5. Only users present in `public.admin_users` with `is_active = TRUE` can access dashboard data or API endpoints.

---

## 2. Role-Based Access Control (RBAC) Matrix

| Capability / Endpoint Group | `viewer` | `reviewer` | `admin` |
|---|:---:|:---:|:---:|
| Sign in & view Dashboard Overview (`/`, `/api/dashboard/summary`) | Yes | Yes | Yes |
| View & search Submissions (`/submissions`, `/api/submissions`) | Yes | Yes | Yes |
| View Incoming Events (`/incoming`, `/api/incoming-transactions`) | Yes | Yes | Yes |
| View Verification History (`/api/verifications`) | Yes | Yes | Yes |
| View Payment Orders (`/orders`, `GET /api/admin/orders`) | Yes | Yes | Yes |
| View Projects, Accounts, Devices (`GET /api/admin/projects`, `receiving-accounts`, `devices`) | Yes | Yes | Yes |
| View Sheets Sync Status (`/sync`, `GET /api/sync/status`) | Yes | Yes | Yes |
| Export Reports CSV / XLSX (`/reports`, `/api/admin/reports/export`) | Yes | Yes | Yes |
| Resolve Manual Review Cases (`POST /api/admin/verifications/:id/resolve`) | No (`401`) | **Yes** | **Yes** |
| Run Matching Engine / Sweep Pending (`POST /api/matching/run`) | No (`401`) | **Yes** | **Yes** |
| Import Bank/MFS Statement CSV (`POST /api/admin/statement-import`) | No (`401`) | **Yes** | **Yes** |
| Retry Failed/Pending Sheets Sync (`POST /api/sync/retry`) | No (`401`) | **Yes** | **Yes** |
| Create Payment Orders (`POST /api/admin/orders`) | No (`401`) | **Yes** | **Yes** |
| Create/Update Projects (`POST`/`PATCH /api/admin/projects`) | No (`401`) | No (`401`) | **Yes** |
| Create Masked Receiving Accounts (`POST /api/admin/receiving-accounts`) | No (`401`) | No (`401`) | **Yes** |
| Register & Enable/Disable Android Devices (`POST`/`PATCH /api/admin/devices`) | No (`401`) | No (`401`) | **Yes** |

---

## 3. Navigation Overview

| Route | Sidebar Label | Primary Purpose |
|---|---|---|
| `/` | **Overview** | KPI counters, BDT financial totals (`Total Expected`, `Total Verified`, `Total Due`, `Partially Paid`, `Overpaid`), and Google Sheets sync health badges. |
| `/submissions` | **Submissions** | Search/filter Google Form claims, inspect verification evidence drawer, and view per-row Sheets sync status. |
| `/incoming` | **Incoming Events** | Inspect raw-redacted Android payment notifications and run **Manual Statement CSV Import Fallback**. |
| `/review` | **Manual Review** | Action queue for `NEEDS_REVIEW`, `DUPLICATE`, and `PENDING` claims with mandatory audit log reasons. |
| `/orders` | **Payment Orders** | Create payment orders and track multi-payment totals (`UNPAID`, `PARTIALLY_PAID`, `PAID`, `OVERPAID`). |
| `/projects` | **Projects & Devices** | (`admin` mutations) Configure Projects, Masked Receiving Accounts, and Authorized Android Devices. |
| `/reports` | **Reports & Export** | Provider-wise & project-wise breakdowns, due payment report, and CSV / Excel (`.xlsx`) downloads. |
| `/sync` | **Sheets Sync** | Monitor `sync_jobs`, inspect DB-vs-Sheets reconciliation mismatches, and trigger safe idempotent retries. |

---

## 4. Managing Projects, Receiving Accounts & Android Devices (`/projects`)

> **Role Required:** `admin` for creating or toggling entries (`reviewer` and `viewer` have read-only access).

### 4.1 Projects
- Enter **Project Name** (e.g., `University Annual Fest 2026`) and **Code** (e.g., `UNIV_FEST_2026`, normalized uppercase) and click **Add Project**.
- Every submission, order, and report can be filtered independently by project.
- Ensure the Google Form's `Payment Purpose / Project` value (or Apps Script `DEFAULT_PROJECT_CODE`) matches an active `project_code`.

### 4.2 Receiving Accounts (Masked Identifiers Only)
- Select **Provider** (`BKASH`, `NAGAD`, `ROCKET`, `BANK_TRANSFER`, or `OTHER`), enter an **Alias** (e.g., `Club bKash Merchant`), and a **Masked ID** (e.g., `****5678`).
- **Security Rule:** Store **only** masked account identifiers (`****5678`) and aliases. Never enter account PINs, OTPs, or mobile banking passwords anywhere in TRXVERIFIED.

### 4.3 Android Devices — One-Time Token Issuance & Compromised Device Revocation
1. **Register a Device:**
   - Enter a unique **Device ID** (e.g., `DEV-PHONE-01`), **Device Name** (e.g., `Treasurer Samsung A54`), optionally select a **Default Account**, and click **Register Device**.
   - An amber banner displays `plainTextTokenOnce` (format: `trxv_dev_...`). **Copy it into the Android Receiver app immediately.** The server stores only its SHA-256 hash (`token_hash`) and will never display the plaintext token again.
2. **Disable a Compromised or Retired Device:**
   - Locate the device in the **Authorized Android Receiving Devices** list and click **Active (Disable)**.
   - Disabled devices (`is_active = false`) are immediately rejected with `403 DEVICE_INACTIVE` on `POST /api/incoming-transactions`.
   - You can re-enable a device via **Disabled (Enable)**, or register a replacement device ID with a fresh token if the old token was exposed.

---

## 5. Managing Payment Orders (`/orders`)

1. Fill in **Order Ref** (e.g., `ORD-1001`), select the **Project**, enter **Customer Name**, and **Expected Amount (BDT)** (e.g., `1000.00`), then click **Create Order**.
2. All money is stored internally in integer minor units (BDT poisha: `1000.00` = `100000`) to avoid rounding drift.
3. As linked submissions are verified (automatically or via `/review`), order totals recalculate automatically:

| Order Status | Meaning |
|---|---|
| `UNPAID` | `verified_amount == 0` and `total_amount > 0` |
| `PARTIALLY_PAID` | `0 < verified_amount < total_amount` (`due_amount > 0`) |
| `PAID` | `verified_amount == total_amount` (`due_amount == 0`) |
| `OVERPAID` | `verified_amount > total_amount` (`due_amount < 0`) |
| `REFUND_PENDING` / `REFUNDED` | Available in the PostgreSQL `order_payment_status` enum for manual refund workflows |

---

## 6. Inspecting Submissions & Incoming Events (`/submissions`, `/incoming`)

### 6.1 Submission Management (`/submissions`)
- **Search & Filter:** Filter by free-text `q` (Name, Email, Sender, TRX ID), **Provider**, **Project**, **Status** (`PENDING`, `VERIFIED`, `NEEDS_REVIEW`, `REJECTED`, `DUPLICATE`, `UNMATCHED`), and **From / To** dates.
- **Verification Details Drawer:** Click **Inspect** on any row to compare side-by-side:
  - **Submitted Claim:** User, Provider, Submitted TRX ID, Submitted Amount, Submitted Sender, Claimed Receiver. Original Google Form payload (`form_response_raw`) is preserved immutably.
  - **Verification Outcome:** Current status, Actual TRX ID, Verified Amount, Actual Sender, Verification Reason, and Google Sheets Sync status (`PENDING_SYNC`, `SYNCING`, `SYNCED`, `FAILED`).

### 6.2 Incoming Events & Statement CSV Import Fallback (`/incoming`)
- **Inspect Events:** Search by TRX ID, Event ID, or Sender, and filter by `Match Status` (`Matched (VERIFIED)`, `UNMATCHED`, `DUPLICATE`, `NEEDS_REVIEW`). Displays `Source Type` (`ANDROID_NOTIFICATION` or `STATEMENT_IMPORT`) and parser confidence %.
- **Manual Statement CSV Import Fallback:** Use this when the receiving Android phone was offline/unavailable or a provider notification omitted TRX ID / sender details:
  1. Download or export the transaction rows from your MFS/bank portal and format them with the exact CSV header:
     ```csv
     provider,trx_id,sender_number,amount,timestamp_iso,account_alias
     BKASH,TRX9988,01711223344,500.00,2026-12-08T10:00:00Z,Primary bKash
     ```
  2. Paste the CSV (header + up to 200 rows per batch) into **Manual Statement CSV Import Fallback** and click **Import Statement Rows**.
  3. Rows are ingested idempotently (`source_type = STATEMENT_IMPORT`, deterministic `EVT-STMT-...` event ID), duplicate rows are skipped cleanly, and any matching `PENDING` or `NEEDS_REVIEW` submissions are automatically evaluated by the Matching Engine.

---

## 7. Resolving Flagged & Duplicate Cases (`/review`)

> **Role Required:** `admin` or `reviewer`.

The **Manual Review Queue** lists submissions currently in `NEEDS_REVIEW`, `DUPLICATE`, or `PENDING` status.

1. Review the submission summary (`Submission ID`, Payer, Provider, Submitted Amount, TRX ID, Sender, Claimed Receiver) and cross-check against `/incoming` or your official MFS/bank statement.
2. Enter a **mandatory audit reason** (minimum 3 characters, e.g., `"Verified against bKash merchant statement #412"`). Requests without a valid reason are rejected.
3. Choose the appropriate resolution action:
   - **Confirm (`CONFIRM`):** Marks the submission `VERIFIED` (recording `verified_amount` from the linked incoming transaction or `submitted_amount` if unlinked), links/locks the incoming transaction (returns `409 CONFLICT` if that incoming transaction already confirmed another submission), recalculates linked `payment_orders`, appends an immutable `audit_logs` row, and syncs Google Sheets.
   - **Reject (`REJECT`):** Marks the submission `REJECTED` with `verified_amount = 0`, appends `audit_logs`, and syncs Sheets. Use for invalid/fraudulent claims or losing duplicate claims.
   - **Resolve Duplicate (`RESOLVE_DUPLICATE`):** Designates the selected submission as the valid `VERIFIED` winner for a contested TRX ID while enforcing the single-use incoming transaction lock. Reject the remaining duplicate submission(s) afterward so order totals and queues stay clean.
   - **Re-run Match (`RERUN_MATCH`):** Re-evaluates the submission through the automated Matching Engine (useful for `PENDING` submissions after an incoming event or statement CSV import arrives), logs `MANUAL_RERUN_MATCH` in `audit_logs`, and syncs Sheets.

> **Immutability Guarantee:** Manual review never modifies original Google Form fields (`form_response_raw`, `submitted_trx_id`, `submitted_amount`, etc.) or deletes rows.

---

## 8. Monitoring Google Sheets Sync (`/sync`)

1. Open **Sheets Sync** (`/sync`) to check:
   - **Google Sheets API configured:** `YES` or `NO (queued safely)`.
   - **Job Counters:** `Total Jobs`, `Synced`, `Pending`, `Failed`.
   - **Recent Jobs Table:** Operation (`SYNC_SUBMISSION`, `SYNC_INCOMING`, `SYNC_VERIFICATION`, `SYNC_SUMMARY`), `Source ID`, `Status`, `Retries`, and `Last Error`.
2. **Idempotent Retry (`admin` / `reviewer`):**
   - Click **Retry Failed / Pending Jobs** (`POST /api/sync/retry`).
   - Every sync updates `Form Responses` by matching `Submission ID` and resolving columns dynamically by header name, upserts `Incoming Transactions` by `Event ID`, upserts `Verification Records` by `Verification ID`, and refreshes `Summary`. Retrying **never creates duplicate spreadsheet rows** and never alters original Google Form columns.

---

## 9. Generating & Exporting Financial Reports (`/reports`)

1. Open **Reports & Export** (`/reports`).
2. Optionally choose a specific **Project** from the dropdown (or leave **All Projects** selected).
3. Inspect the live summaries:
   - **Provider-wise Breakdown** (submission count and verified BDT total per provider)
   - **Project-wise Breakdown** (submission count and verified BDT total per project)
   - **Due Payment Report** (all orders with `due_amount > 0`)
4. Click **Export CSV** (`trxverified-report.csv`, RFC-4180 escaped) or **Export Excel (.xlsx)** (`trxverified-report.xlsx`, worksheet `Payment Report`) to download the filtered report directly from `/api/admin/reports/export`.
