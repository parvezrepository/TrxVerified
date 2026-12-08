# TRXVERIFIED — System Architecture

## 1. Purpose & Scope
**TRXVERIFIED** is a reusable, multi-project **Universal Transaction ID Verification & Payment Reconciliation System**. It reconciles user-submitted payment claims (Google Forms → Google Sheets) against incoming payment notifications captured by an authorized Android `NotificationListenerService`, using **Supabase PostgreSQL** as the single source of truth and **Next.js** for the REST API, Matching Engine, and Admin Dashboard.

Supported use cases include university payments, T-shirt orders, event registrations, course subscriptions, product purchases, and service payments across multiple independent `projects` and `receiving_accounts`.

> **Alert Policy:** There are **zero** Telegram bots, WhatsApp alerts, or admin email alerts. All monitoring and manual review take place exclusively inside the Admin Dashboard.

---

## 2. Technology Stack

| Layer | Technology | Responsibility |
|---|---|---|
| **Frontend & Dashboard** | Next.js (App Router), TypeScript, Tailwind CSS | Responsive Admin Dashboard, SSR auth protection, CSV/XLSX reports |
| **Backend API & Engine** | Next.js Route Handlers (TypeScript), Zod | Input validation, auth guards, idempotent ingestion, Matching Engine, Sheets sync |
| **Shared Contracts** | `@trxverified/shared` (TypeScript workspace pkg) | Canonical enums, types, Zod schemas, TRX/phone/provider/minor-unit money normalizers |
| **Database & Auth** | Supabase (PostgreSQL, Supabase Auth, RLS) | Authoritative state, ACID transactions, partial unique indexes, audit logs |
| **Google Integration** | Google Forms, Google Sheets API v4, Apps Script | Installable `onFormSubmit` trigger, `LockService`, 4-tab non-destructive writeback |
| **Android Receiver** | Kotlin, `NotificationListenerService`, Room, WorkManager | Authorized payment notification parsing, offline queue, retryable HTTPS sync |
| **Deployment** | Vercel (Web/API), Supabase (DB/Auth), Android APK | Cloud-hosted web/API & database with device-authorized APK |

---

## 3. Data Ownership & Source of Truth

1. **Supabase PostgreSQL is the authoritative source of truth** for all submissions, incoming transactions, verification states, payment order totals, sync jobs, and audit logs.
2. **Google Sheets is an operational connected spreadsheet**:
   - Original Google Form columns are **never overwritten**.
   - System-managed verification columns are located dynamically by header name and updated via `Submission ID`.
3. **Resilience on Google Sheets failure:**
   - Verified database records are never rolled back or discarded if Google Sheets synchronization fails.
   - Failed syncs are recorded in `sync_jobs` as `FAILED` / `PENDING_SYNC` and retried safely without creating duplicate spreadsheet rows.
4. **Monetary Precision:**
   - All amounts are normalized to **integer minor units (`BIGINT`, e.g. BDT poisha: `100 = 1.00 BDT`)** before storage and calculation on the backend.

---

## 4. System Architecture & Data Flow Diagrams

### 4.1 Component Architecture
```mermaid
flowchart LR
    Payer["Payer / Customer"] -->|"1. Payment"| PayApp["bKash / Nagad / Rocket / Bank"]
    Payer -->|"2. Form Submit"| GForm["Google Form"]
    GForm -->|"Appends Row"| GSheet["Google Spreadsheet (4 Tabs)"]
    GSheet -->|"3. Apps Script onFormSubmit (HMAC)"| API["Next.js Backend API"]
    PayApp -->|"Push Notification"| Android["Android Receiver (NotificationListenerService)"]
    Android -->|"4. HTTPS POST (Device Token)"| API
    API <-->|"5. Authoritative R/W + Matching + Audit"| PG[("Supabase PostgreSQL + Auth + RLS")]
    API -->|"6. Batch Writeback & Reconciliation"| GSheet
    Admin["Admin User"] <-->|"7. Supabase Auth + Review"| UI["Admin Dashboard (Next.js)"]
    UI <-->|"Authoritative Reads & Manual Resolution"| API
```

### 4.2 Dual-Order Event Arrival Flow
```mermaid
sequenceDiagram
    autonumber
    participant GF as Google Form / Apps Script
    participant API as Backend API & Matching Engine
    participant DB as Supabase PostgreSQL
    participant GS as Google Sheets API
    participant AD as Android Receiver

    Note over GF,AD: Path A: Form arrives first; Path B: Notification arrives first
    GF->>API: POST /api/submissions (submission_id, trx_id, amount, sender)
    API->>DB: Upsert payment_submissions (PENDING)
    API->>DB: Lookup incoming_transactions by normalized (provider, trx_id)
    alt Notification not received yet
        API->>DB: Keep PENDING + audit_log
    else Notification already stored (UNMATCHED)
        API->>DB: Evaluate match rules -> VERIFIED / NEEDS_REVIEW / DUPLICATE
        API->>DB: Recalculate payment_orders totals
    end
    API->>GS: Sync Form Responses + Verification Records + Summary

    AD->>API: POST /api/incoming-transactions (event_id, provider, trx_id, amount)
    API->>DB: Idempotent insert incoming_transactions
    API->>DB: Lookup PENDING payment_submissions by normalized (provider, trx_id)
    alt No submission exists yet
        API->>DB: Store as UNMATCHED
    else Matching submission(s) found
        API->>DB: Evaluate match rules -> VERIFIED / NEEDS_REVIEW / DUPLICATE
        API->>DB: Recalculate payment_orders totals
    end
    API->>GS: Sync Incoming Transactions + Form Responses + Verification Records + Summary
```

---

## 5. Project Folder Structure

```text
Trxid Verifier/
├── docs/                       # Living documentation (Architecture, Schema, API, Status, Changelog)
├── packages/shared/            # Canonical enums, TypeScript types, Zod schemas, normalizers
├── supabase/                   # Authoritative PostgreSQL migrations, RLS policies, seed data
├── apps/
│   ├── web/                    # Next.js App Router (REST API, Matching Engine, Sheets Sync, Dashboard)
│   └── android/                # Kotlin Android Notification Receiver app
├── integrations/apps-script/   # Google Forms/Sheets Apps Script trigger & sheet setup
├── package.json                # Monorepo npm workspace scripts
└── tsconfig.base.json
```

---

## 6. Security Boundaries
- Supabase `service_role` key, Google Service Account private key, and Apps Script HMAC secret exist **only** in server environment variables (`apps/web`) and Apps Script `PropertiesService` / Android `EncryptedSharedPreferences` (device token only).
- Android app never requests Accessibility permissions, PINs, OTPs, or account passwords.
- All Admin API routes verify an authenticated Supabase Admin session before accessing data.
