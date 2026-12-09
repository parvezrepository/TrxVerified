# TRXVERIFIED

**Universal Transaction ID Verification & Payment Reconciliation System**

[![Next.js](https://img.shields.io/badge/Next.js-15.2-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.0-149ECA?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_%2B_RLS-3ECF8E?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com/)
[![Android](https://img.shields.io/badge/Android-Kotlin_%7C_SDK_35-3DDC84?style=flat-square&logo=android&logoColor=white)](https://developer.android.com/)
[![Google Sheets API](https://img.shields.io/badge/Google_Sheets_API-v4-34A853?style=flat-square&logo=googlesheets&logoColor=white)](https://developers.google.com/sheets/api)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)](LICENSE)

> Live Deployment: [trx-verified.vercel.app](https://trx-verified.vercel.app) · [API Contracts](docs/API_CONTRACTS.md) · [Architecture](docs/ARCHITECTURE.md) · [Database Schema](docs/DATABASE_SCHEMA.md) · [Deployment Guide](docs/DEPLOYMENT_GUIDE.md)

---

## Table of Contents

- [Overview](#overview)
- [Problem Statement & Solution](#problem-statement--solution)
- [Key Features](#key-features)
- [Screenshots](#screenshots)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Reconciliation Workflow](#reconciliation-workflow)
- [Database Schema & ER Diagram](#database-schema--er-diagram)
- [API Documentation](#api-documentation)
- [Installation & Setup Guide](#installation--setup-guide)
- [Environment Variables](#environment-variables)
- [Project Directory Structure](#project-directory-structure)
- [Testing & CI Verification](#testing--ci-verification)
- [Security Architecture](#security-architecture)
- [Future Improvements](#future-improvements)
- [Contributing](#contributing)
- [License](#license)
- [Author](#author)

---

## Overview

**TRXVERIFIED** is a multi-project **Payment Verification and Reconciliation Ledger** designed for finance and event operators handling high-volume mobile financial service (MFS) payments in Bangladesh — including **bKash**, **Nagad**, **Rocket (DBBL)**, and **Bank Transfers**.

Users submit payment claims through **Google Forms** (backed by **Google Sheets**), while incoming payment alerts are captured automatically from an authorized **Android Notification & SMS Receiver** APK. A Next.js backend persists both streams in **Supabase PostgreSQL** as the single authoritative source of truth, runs deterministic matching rules, supports manual Claim-vs-Proof resolution in an Admin Console (featuring switchable **Calm** and **Liquid Emerald** UI themes), and writes verification outcomes back to the originating Google Spreadsheet without disturbing user-submitted columns.

---

## Problem Statement & Solution

### The Problem
Organizations collecting payments via Google Forms and mobile wallets commonly run into:
- **Manual Spreadsheet Cross-Checking:** Operators spend hours visually matching form TRX IDs against SMS logs.
- **Race Conditions & Asynchronous Arrival:** Payers sometimes submit the Google Form before the bank push arrives (or vice versa), causing premature rejections.
- **Floating-Point & Duplicate Claim Bugs:** Unvalidated spreadsheets allow two users to submit the same TRX ID or introduce rounding errors in partial/installment payments.
- **Google Sheet Fragility:** Editing formulas or inserting columns breaks Apps Script indices and overwrites user responses.

### The Proposed Solution
TRXVERIFIED replaces ad-hoc manual checking with a **five-pillar reconciliation pipeline**:
1. **Authoritative PostgreSQL Ledger:** Supabase PostgreSQL stores every claim, incoming event, verification record, order balance, sync job, and append-only audit entry.
2. **Idempotent Dual-Order Matching:** Submissions (`POST /api/submissions`) and incoming payment events (`POST /api/incoming-transactions`) can arrive in any order and are re-evaluated automatically within a configurable time window (`MATCHING_TIME_WINDOW_HOURS`, default `72` hours).
3. **Database-Enforced Uniqueness:** Partial unique indexes (`uq_single_verified_incoming_tx`, `uq_incoming_provider_account_trx`) make it impossible at the SQL level for one real incoming transaction to confirm two different claims.
4. **Integer Minor-Unit Precision:** All monetary figures are converted server-side into integer minor units (`BIGINT` poisha) and displayed in Bangladesh `en-IN` lakh grouping (`৳ 1,24,500.00`).
5. **Non-Destructive Multi-Sheet Sync:** Column locations are resolved strictly by header name rather than column index, original Google Form columns remain immutable, and failed Sheets writes queue safely into `sync_jobs` for idempotent retry.

---

## Key Features

- **Multi-Project, Fixed Amount & Pre-Order Routing:** Operate independent collection projects (`projects`) and project-linked masked receiving accounts (`receiving_accounts`) across multiple Google Forms and multiple Google Spreadsheets (`SheetsGatewayResolver` resolves dynamically per submission `google_sheet_id` and tab name).
  - Supports optional project-level **Fixed Amount** (`fixed_amount`), **Quantity × Fixed Amount** calculation (`quantity`, `unit_amount`), custom **Send Money instructions** (`payment_instructions`), and **Strict Account Routing** (`strict_receiver_match`) so under/over-paid or cross-account claims route to `NEEDS_REVIEW`.
- **Public Pre-Order Form & PII-Redacted Status Checker (`/pay/[projectCode]`, `/status`):** Share project-specific hosted payment forms that reflect live admin `fixed_amount` / receiving number updates and sync to DB + Google Sheets, plus a public status checker (`/status`) where payers verify their claim state using a Submission ID or TRX ID without exposing PII.
- **Deterministic Matching Engine (`AUTO_MATCHER`):**
  - Normalizes TRX IDs (strips whitespace and zero-width Unicode characters, uppercases), Bangladesh MSISDNs (`+8801...` / `17...` → `01XXXXXXXXX`), providers, and amounts via `@trxverified/shared`.
  - Routes exact verified matches to `VERIFIED`, unarrived proofs to `PENDING`, missing/mismatched fields or low parsing confidence (`< 0.70`) to `NEEDS_REVIEW`, and competing claims to `DUPLICATE`.
  - Automatically aggregates multi-payment orders into `UNPAID`, `PARTIALLY_PAID`, `PAID`, or `OVERPAID`, and includes standalone verified submissions in financial totals (`Total Verified` & Google Sheet `Summary`).
- **Android Notification & SMS Bridge (`apps/android`):**
  - Captures official wallet push notifications (`com.bKash.customerapp`, `com.konasl.nagad`, `com.dbbl.mfs.rocket`) **and** carrier SMS alerts via messaging apps (`Google Messages`, `Samsung Messages`, `AOSP MMS`, `Xiaomi/OnePlus/Oppo` messaging apps).
  - Unconditionally rejects OTP, PIN, password, and login security notifications (`SensitiveMessageGuard`).
  - Buffers offline events durably in a local **Room** database and retries via **WorkManager** with exponential backoff.
  - Exposes live Room `Flow` queue counters, `Test Server Health`, and encrypted credential storage (`EncryptedSharedPreferences` + AES-256-GCM).
- **Admin Dashboard with Switchable Calm & Liquid Emerald UI (`apps/web`):**
  - **Calm Theme** (Light Paper & Carbon Dark) + **Liquid Emerald** glass theme persisted in `localStorage`.
  - **Signature `LiquidLedger` Component:** Single horizontal financial summary strip backed by an interactive Canvas 2D dual-sine water surface reacting to pointer movement and CTA `splash()` events (DPR capped at 2, static frame under `prefers-reduced-motion`). Includes an admin-only **Reset Totals** (`POST /api/admin/reset`) action to clear transactional data while preserving projects, devices, and audit logs.
  - **Manual Review Queue (`/review`) & Fast Non-Blocking Sync:** Queue rail paired with a **Claim vs Proof** comparison panel highlighting field mismatches with amber washes, duplicate claimant alerts, unmatched incoming linking, amount overrides, audit notes, and resolution actions (`Approve & Verify`, `Mark Partial`, `Reject Claim`, `Re-run Match`, `Skip`), backed by Next.js `after()` deferred Sheets write-back and per-row Sheets re-sync (`/submissions`).
  - **Full Admin CRUD & Operations:** Manage projects, project-linked receiving accounts, Android device tokens (`ROTATE_TOKEN`, `Delete`), and orders (`Edit`, `Cancel`, `Delete`) across `/orders` and `/projects`, plus shared `LedgerTable` + `Toolbar` and CSV / Excel (`.xlsx`) downloads.
- **No External Chat/Email Alert Bloat:** Strictly zero Telegram bots, WhatsApp webhooks, or admin SMTP/Twilio email alerts — every review workflow stays inside the authenticated console.

---

## Screenshots

### Android Receiver App (Pixel 7 — Android 15, API 35)

| Credential Config & Server Health Check | Payment Providers & Live Diagnostic Queue |
| :---: | :---: |
| ![TRXVERIFIED Android Receiver Top View](docs/screenshots/android-ui-top.jpg) | ![TRXVERIFIED Android Receiver Bottom View](docs/screenshots/android-ui-bottom.jpg) |

*(Web dashboard screenshots can be captured locally after sign-in at `/login` across both `Calm` and `Liquid Emerald` modes.)*

---

## Technology Stack

| Layer | Technologies Used | Purpose |
| :--- | :--- | :--- |
| **Web Frontend** | Next.js `15.2` (App Router), React `19.0`, TypeScript `5.7` (strict), Tailwind CSS `v4`, Lucide React, `Plus Jakarta Sans` + `JetBrains Mono` | Admin Console (`/login`, `/`, `/submissions`, `/incoming`, `/review`, `/orders`, `/projects`, `/reports`, `/sync`), Public Portal (`/pay/[projectCode]`, `/status`), & Canvas 2D `LiquidLedger` |
| **Backend & API** | Next.js Route Handlers, Zod `3.24`, Node `crypto`, `xlsx` (`0.18.5`) | Input validation, HMAC/Bearer auth, Matching Engine, CSV/XLSX reports, Vercel Cron handler |
| **Shared Domain Pkg** | `@trxverified/shared` (TypeScript workspace package) | Canonical enums, types, Zod schemas, TRX/phone/provider/minor-unit money normalizers |
| **Database & Auth** | Supabase (PostgreSQL, `@supabase/ssr`, `@supabase/supabase-js`, Row Level Security) | Authoritative state, ACID updates, partial unique indexes, RBAC (`admin`, `reviewer`, `viewer`), audit logs |
| **Google Integration** | Google Forms, Google Apps Script (`Code.gs`, `SheetManager.gs`, `ApiClient.gs`), `googleapis` `148.0` (Sheets API v4) | Form trigger + 5-min retry worker, `LockService` safety, dynamic multi-spreadsheet header-based write-back |
| **Android App** | Kotlin, Android SDK `35` (`minSdk 26`), Material 3, `NotificationListenerService`, Room `2.6.1`, WorkManager `2.10.0`, OkHttp `4.12.0`, `EncryptedSharedPreferences` | Push & SMS capture, OTP guard, encrypted config, offline Room queue, HTTPS sync worker |
| **Testing & CI** | Vitest `3.0.5`, JUnit 4, Espresso / MockWebServer, GitHub Actions (`CI`) | Unit tests, SSR UI integration tests, 20-case E2E suite, HTTP smoke suite, Android unit/APK build |

---

## System Architecture

```mermaid
flowchart LR
    Payer["Payer / Customer"] -->|"1. Send Money / Payment"| MFS["bKash · Nagad · Rocket · Bank"]
    Payer -->|"2. Submit Claim"| GForm["Google Form(s)"]
    GForm -->|"Appends Row"| GSheet["Google Spreadsheet(s)\n(Form Responses · Incoming · Verification · Summary)"]
    GSheet -->|"3. onFormSubmit + Retry\nHMAC-SHA256 Signed POST"| API["Next.js App Router API\n(/api/*)"]
    MFS -->|"Push / SMS Notification"| Android["Android Receiver APK\n(NotificationListenerService + Room + WorkManager)"]
    Android -->|"4. HTTPS POST\nBearer Token + X-Device-Id"| API
    API <-->|"5. Matching Engine · Order Totals\nAppend-Only Audit Logs"| PG[("Supabase PostgreSQL\nRLS + Partial Unique Indexes")]
    API -->|"6. Non-Destructive Batch Writeback\n(Service Account v4)"| GSheet
    Admin["Finance Operator"] <-->|"7. Supabase SSR Session\nCalm / Liquid Emerald UI"| UI["Admin Console\n(Next.js 15 + LiquidLedger)"]
    UI <-->|"Authenticated Reads & Manual Review"| API
```

---

## Reconciliation Workflow

```mermaid
sequenceDiagram
    autonumber
    participant GF as Google Form / Apps Script
    participant API as Backend API & Matching Engine
    participant DB as Supabase PostgreSQL
    participant GS as Google Sheets API v4
    participant AD as Android Receiver APK

    Note over GF,AD: Supports Claim-first OR Notification-first arrival
    GF->>API: POST /api/submissions (X-Apps-Script-Timestamp + X-Apps-Script-Signature)
    API->>DB: Idempotent insert payment_submissions (PENDING)
    API->>DB: Lookup unmatched incoming_transactions by (provider, normalized trx_id)
    alt Incoming event not received yet
        API->>DB: Remain PENDING + write audit_logs
    else Matching incoming transaction found
        API->>DB: Evaluate amounts, sender, confidence & 72h window -> VERIFIED / NEEDS_REVIEW / DUPLICATE
        API->>DB: Recalculate payment_orders (PAID / PARTIALLY_PAID / OVERPAID)
    end
    API->>GS: Sync status columns to originating tab + Verification Records + Summary

    AD->>API: POST /api/incoming-transactions (Authorization: Bearer + X-Device-Id)
    API->>DB: Verify SHA-256 device token_hash + idempotent insert (event_id / provider+trx)
    API->>DB: Sweep matching PENDING submissions
    API->>GS: Sync Incoming Transactions + matched Submission rows
```

---

## Database Schema & ER Diagram

Defined across [0001_init_enums_and_core_tables.sql](supabase/migrations/0001_init_enums_and_core_tables.sql), [0002_indexes_constraints_triggers.sql](supabase/migrations/0002_indexes_constraints_triggers.sql), and [0003_rls_policies.sql](supabase/migrations/0003_rls_policies.sql):

```mermaid
erDiagram
    projects ||--o{ receiving_accounts : "scopes"
    projects ||--o{ payment_orders : "owns"
    projects ||--o{ payment_submissions : "collects"
    receiving_accounts ||--o{ receiving_devices : "default_account"
    receiving_accounts ||--o{ incoming_transactions : "receives"
    payment_orders ||--o{ payment_submissions : "aggregates"
    payment_submissions ||--o{ verification_records : "evaluated_by"
    incoming_transactions ||--o{ verification_records : "matched_with"

    projects {
        uuid id PK
        text project_name
        text project_code UK
        boolean is_active
    }
    receiving_accounts {
        uuid id PK
        text provider
        text account_alias
        text account_identifier_masked
        text currency
        uuid project_id FK
    }
    receiving_devices {
        uuid id PK
        text device_id UK
        text device_name
        text token_hash
        uuid receiving_account_id FK
        boolean is_active
        timestamptz last_seen_at
    }
    admin_users {
        uuid user_id PK
        text email UK
        text role
        boolean is_active
    }
    payment_orders {
        uuid id PK
        text order_reference UK
        uuid project_id FK
        bigint total_amount
        bigint verified_amount
        bigint due_amount
        order_payment_status payment_status
    }
    payment_submissions {
        uuid id PK
        text submission_id UK
        uuid order_id FK
        uuid project_id FK
        text provider
        text submitted_trx_id
        bigint submitted_amount
        text google_sheet_id
        text google_sheet_tab
        verification_status verification_status
        sync_status synchronization_status
    }
    incoming_transactions {
        uuid id PK
        text event_id UK
        text provider
        text trx_id
        bigint received_amount
        numeric parsing_confidence
        verification_status match_status
    }
    verification_records {
        uuid id PK
        uuid submission_id FK
        uuid incoming_transaction_id FK
        verification_status match_status
        bigint verified_amount
        text verification_method
        text verification_reason
    }
    audit_logs {
        uuid id PK
        text entity_type
        text entity_id
        text action
        text actor_id
        text reason
    }
    sync_jobs {
        uuid id PK
        text source_type
        text source_id
        text operation
        sync_status sync_status
        int retry_count
    }
```

Key PostgreSQL invariants:
- `uq_single_verified_incoming_tx`: Partial unique index on `verification_records(incoming_transaction_id)` `WHERE match_status = 'VERIFIED'` guaranteeing one incoming payment can never verify two submissions.
- `uq_incoming_provider_account_trx`: Null-safe uniqueness preventing duplicate normalized TRX ingestion per provider and receiving account.
- **Row Level Security (RLS):** Enabled on all 10 tables; public callers have zero direct table access, and active admin roles are checked via `is_active_admin_user()` and `is_admin_or_reviewer()`.

---

## API Documentation

All API responses return a uniform JSON envelope (`{ success, data, error, meta: { requestId, timestamp } }`). Full request/response schemas live in [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md).

| Method & Path | Authentication | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public (read-only status) | Health check reporting `supabaseConfigured`, `sheetsConfigured`, and `matchingWindowHours` |
| `GET /api/public/projects/:code` | Public (read-only project config) | Fetch active project fixed amount, instructions, and receiving accounts for `/pay/[projectCode]` |
| `POST /api/public/submissions` | Public (hosted `/pay` form) | Submit built-in pre-order payment claims (`quantity × fixed_amount` + auto-match & sheet sync) |
| `GET /api/public/status` | Public (PII-redacted lookup) | Query sanitized payment verification status by `submissionId` or `trxId` (`/status`) |
| `POST /api/submissions` | Apps Script HMAC (`X-Apps-Script-Timestamp` + `X-Apps-Script-Signature`) | Idempotent ingestion of Google Form claims (`submissionId`) + auto-match & deferred sheet sync |
| `POST /api/incoming-transactions` | Android Device Bearer Token + `X-Device-Id` | Idempotent ingestion of push/SMS payment alerts + pending submission sweep |
| `GET /api/submissions` | Supabase Admin Session | Paginated search & filter (`q`, `provider`, `projectId`, `status`, `from`, `to`, `page`, `limit`) |
| `GET /api/incoming-transactions` | Supabase Admin Session | Paginated incoming event search & match-status filtering |
| `GET /api/verifications` | Supabase Admin Session | Verification history joined to submission & incoming evidence |
| `GET /api/dashboard/summary` | Supabase Admin Session | Authoritative KPI counts, minor-unit financial totals, and sync health counts |
| `POST /api/matching/run` | Supabase Admin Session (`admin` / `reviewer`) | Manual trigger for `SINGLE` re-match or `SWEEP_PENDING` batch sweep |
| `POST /api/admin/verifications/:id/resolve` | Supabase Admin Session (`admin` / `reviewer`) | Manual resolution (`CONFIRM`, `REJECT`, `MARK_NEEDS_REVIEW`, `RESOLVE_DUPLICATE`, `RERUN_MATCH`) with mandatory audit reason |
| `GET / POST / PATCH / DELETE /api/admin/projects` | Supabase Admin Session (`admin` / `reviewer`) | Manage collection projects (`fixed_amount`, `payment_instructions`, `strict_receiver_match`, Sheet binding, active state) |
| `GET / POST / PATCH / DELETE /api/admin/receiving-accounts` | Supabase Admin Session (`admin` / `reviewer`) | Manage masked wallet/bank accounts with optional `project_id` binding (never stores PINs or credentials) |
| `GET / POST / PATCH / DELETE /api/admin/devices` | Supabase Admin Session (`admin` only for mutations) | Register, deactivate, rotate tokens (`ROTATE_TOKEN`), or delete Android receiver devices (SHA-256 token hash) |
| `GET / POST / PATCH / DELETE /api/admin/orders` | Supabase Admin Session (`admin` / `reviewer`) | Create, edit, cancel (`CANCELLED`), delete, and inspect multi-payment orders |
| `POST /api/admin/reset` | Supabase Admin Session (`admin` only) | Reset transactional totals & records (`confirmText: "RESET"`) while keeping projects, accounts, devices, and audit logs |
| `POST /api/admin/statement-import` | Supabase Admin Session (`admin` / `reviewer`) | Fallback CSV bank/MFS statement ingestion |
| `GET /api/admin/reports/export` | Supabase Admin Session | Export filtered reconciliation reports (`?format=csv` or `?format=xlsx`) |
| `GET /api/sync/status`, `POST /api/sync/retry`, & `POST /api/sync/submission` | Supabase Admin Session | Inspect Google Sheets sync jobs & DB-vs-Sheet mismatches; retry batch or single-submission sync |
| `GET /api/cron/sync-retry` | `Authorization: Bearer <CRON_SECRET>` | Automated daily Vercel Cron (`0 0 * * *`) running pending match sweep + sync retries |

---

## Installation & Setup Guide

### Prerequisites
- **Node.js `22+`** and **npm `10+`**
- **Supabase** project (cloud or local Supabase CLI)
- **Google Cloud** project with **Google Sheets API v4** enabled & a Service Account JSON key
- **Android Studio / Gradle `9.2+`** & **JDK `17`** (to build or customize the Android Receiver APK)

### 1. Clone & Install Workspace Dependencies
```bash
git clone https://github.com/parvezrepository/TrxVerified.git
cd TrxVerified
npm ci
```

### 2. Provision Supabase Database
Apply the migrations in order inside Supabase SQL Editor (or via Supabase CLI) and optionally run [seed.sql](supabase/seed.sql):
1. [0001_init_enums_and_core_tables.sql](supabase/migrations/0001_init_enums_and_core_tables.sql)
2. [0002_indexes_constraints_triggers.sql](supabase/migrations/0002_indexes_constraints_triggers.sql)
3. [0003_rls_policies.sql](supabase/migrations/0003_rls_policies.sql)
4. [0004_project_fixed_amount.sql](supabase/migrations/0004_project_fixed_amount.sql)
5. [0005_preorder_and_account_routing.sql](supabase/migrations/0005_preorder_and_account_routing.sql)
6. Insert your Supabase Auth operator account into `admin_users` with `role = 'admin'` and `is_active = TRUE`.

### 3. Configure Environment & Run Web Console Locally
Copy [apps/web/.env.production.example](apps/web/.env.production.example) to `apps/web/.env.local` (or `apps/web/.env`), populate your credentials, and start the dev server:
```bash
npm run dev
```
The dashboard launches at `http://localhost:3000`.

### 4. Connect Google Forms & Sheets (Apps Script)
Full setup instructions live in [integrations/apps-script/README.md](integrations/apps-script/README.md):
1. Share your Google Sheet as **Editor** with your `GOOGLE_SERVICE_ACCOUNT_EMAIL`.
2. Open the Google Sheet → **Extensions → Apps Script** and add [Code.gs](integrations/apps-script/Code.gs), [SheetManager.gs](integrations/apps-script/SheetManager.gs), and [ApiClient.gs](integrations/apps-script/ApiClient.gs).
3. In **Project Settings → Script Properties**, add `BACKEND_URL`, `WEBHOOK_SECRET`, and `DEFAULT_PROJECT_CODE`.
4. Run `setupSpreadsheetStructure` once from `SheetManager.gs` to initialize all 4 tabs and system header columns.
5. Add installable triggers for `onFormSubmit` (*From spreadsheet → On form submit*) and `retryPendingSubmissions` (*Time-driven → Every 5 minutes*).

### 5. Build & Configure Android Receiver APK
```bash
cd apps/android
gradle :app:testDebugUnitTest :app:assembleDebug --no-daemon
```
Install `apps/android/app/build/outputs/apk/debug/app-debug.apk` on Android `8.0+` (API `26+`), grant **Notification Access** for `TRXVERIFIED Payment Listener`, register your device under `/projects` in the Web Admin Console, and save your HTTPS `Backend URL`, `Device ID`, and one-time `Device Bearer Token` inside the app.

---

## Environment Variables

Template reference from [apps/web/.env.production.example](apps/web/.env.production.example):

| Variable | Scope | Required | Description |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public / Browser + Server | Yes | Your Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public / Browser + Server | Yes | Supabase anonymous/public key for SSR login |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only | Yes | Privileged key for webhook ingestion, matching, and cron |
| `APPS_SCRIPT_WEBHOOK_SECRET` | Server-only | Yes | Shared secret (`>= 16` chars; recommended 64 hex) for HMAC verification |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Server-only | Yes* | GCP Service Account email granted Editor access on target Google Sheets |
| `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | Server-only | Yes* | PEM private key with escaped `\n` newlines |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | Server-only | Optional | Default spreadsheet ID when a submission does not supply `googleSheetId` |
| `MATCHING_TIME_WINDOW_HOURS` | Server-only | Optional | Timestamp proximity window for matching (default `72`) |
| `CRON_SECRET` | Server-only | Yes (Cron) | Bearer token (`>= 16` chars) verified by `GET /api/cron/sync-retry` |

*\*If Google Sheets credentials are omitted, database verification continues uninterrupted and sync jobs stay queued in `PENDING_SYNC`.*

**Google Apps Script Properties** (configured in Apps Script UI):
- `BACKEND_URL` — Deployed base URL (e.g. `https://trx-verified.vercel.app`)
- `WEBHOOK_SECRET` — Matches `APPS_SCRIPT_WEBHOOK_SECRET`
- `DEFAULT_PROJECT_CODE` — Fallback code when form omits a project (defaults to `GENERAL_SERVICE`)
- `FIXED_AMOUNT` — Optional unit price in BDT (`Quantity × FIXED_AMOUNT`) when using fixed-amount pre-order forms without an Amount field

---

## Project Directory Structure

```text
Trxid Verifier/
├── .github/workflows/
│   └── ci.yml                       # GitHub Actions CI (Web/Shared, Android APK, Policy Check)
├── apps/
│   ├── android/                     # Kotlin Android Notification & SMS Receiver APK
│   │   ├── app/src/main/java/com/trxverified/receiver/
│   │   │   ├── data/                # Room queue database & EncryptedSharedPreferences store
│   │   │   ├── model/               # Provider, sync state, and transaction models
│   │   │   ├── network/             # HTTPS-only OkHttp BackendApiClient + /api/health check
│   │   │   ├── parser/              # App-push + SMS messaging parser, normalizer & OTP guard
│   │   │   ├── service/             # PaymentNotificationListenerService
│   │   │   ├── ui/                  # Edge-to-edge MainActivity & live Room Flow queue console
│   │   │   └── worker/              # WorkManager exponential backoff sync worker
│   │   ├── app/src/test/            # JUnit NotificationParserTest suite (8 tests)
│   │   └── app/src/androidTest/     # Espresso UI, Room DAO, & MockWebServer TLS runtime tests
│   └── web/                         # Next.js 15 App Router Web Console & REST API
│       ├── .env.production.example
│       ├── vercel.json              # Security headers & daily Vercel Cron configuration
│       ├── src/
│       │   ├── app/(auth)/login/    # Admin Console Sign In (split layout, Calm/Liquid switchable)
│       │   ├── app/(dashboard)/     # Overview, Submissions, Incoming, Review, Orders, Projects, Reports, Sync
│       │   ├── app/pay/[projectCode]/ # Public project-specific pre-order payment form
│       │   ├── app/status/          # Public PII-redacted payment status checker
│       │   ├── app/api/             # 21 Route Handlers (webhooks, public portal, matching, admin CRUD/reset, reports, cron)
│       │   ├── components/          # DashboardShell, StatusBadge, and ui/ primitives (LiquidLedger, LedgerTable, Toolbar)
│       │   └── lib/                 # Auth guards, Supabase/InMemory repos, Matching Engine, Sheets sync, mock fallback
│       └── tests/                   # Unit, Integration, SSR UI, E2E (20 cases), & HTTP Smoke suites
├── docs/                            # Architecture, Schema, API Contracts, Guides, & clean UI screenshots
├── integrations/apps-script/        # Google Apps Script triggers, SheetManager & signed HTTPS client
├── packages/shared/                 # @trxverified/shared (enums, Zod schemas, normalizers, minor-unit money helpers)
└── supabase/
    ├── migrations/                  # 0001_init .. 0005_preorder_and_account_routing
    └── seed.sql                     # Development seed projects & masked receiving account
```

---

## Testing & CI Verification

The repository runs automated checks across TypeScript packages, Next.js SSR/API/E2E/Smoke suites, Android unit tests, and GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)):

```bash
# Typecheck across @trxverified/shared and @trxverified/web
npm run typecheck

# ESLint check
npm run lint

# Unit + integration + SSR dashboard component tests (6 shared + 56 web)
npm run test

# Full end-to-end reconciliation flow tests (20 tests)
npm run test:e2e

# Build shared & web production bundles
npm run build

# Live Next.js HTTP smoke verification (5 checks against `next start`)
npm run test:smoke

# Run the full JS/TS verification pipeline sequentially
npm run verify:all

# Android unit tests & debug APK build (requires JDK 17 & Android SDK)
cd apps/android && gradle :app:testDebugUnitTest :app:assembleDebug --no-daemon
```

---

## Security Architecture

- **Signed Apps Script Webhooks:** Every submission request is verified using `crypto.timingSafeEqual` over `HMAC-SHA256(<epoch_ms>.<raw_body>)` with a strict `5`-minute replay skew window ([hmac.ts](apps/web/src/lib/auth/hmac.ts)).
- **One-Time Plaintext Device Tokens:** Admin registration returns the Android bearer token (`trxv_dev_...`) once at creation; PostgreSQL stores only its SHA-256 `token_hash` ([device.ts](apps/web/src/lib/auth/device.ts)).
- **Android Hardware-Backed Secret Storage & Sensitive Message Guard:** Credentials live in Android Keystore `EncryptedSharedPreferences` (`usesCleartextTraffic="false"`), and `SensitiveMessageGuard` drops OTP, PIN, password, and login security alerts before parsing or logging.
- **Database Deny-by-Default RLS & Audit Trail:** Supabase RLS blocks anonymous reads/writes across all 10 tables; manual approvals and automated status transitions append immutable records to `audit_logs`.
- **Hardened HTTP Headers:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin` configured via [vercel.json](apps/web/vercel.json).

---

## Future Improvements

- Direct webhook listeners for official MFS merchant settlement APIs (removing dependency on phone notifications where merchant APIs are available).
- Server-side OCR / screenshot verification aid for payment slip attachments submitted via Google Forms.
- Configurable multi-currency conversion & automated refund workflow states (`REFUND_PENDING` → `REFUNDED`).
- Automated scheduled database backups and multi-operator audit digest views inside the Admin Console.

---

## Contributing

Contributions, bug reports, and pull requests are welcome:
1. Fork the repository and create a topic branch (`git checkout -b feat/your-feature`).
2. Follow TypeScript strict rules (`@trxverified/shared` normalization helpers for money, phones, and TRX IDs).
3. Run `npm run verify:all` (and Android tests if modifying `apps/android`) before opening a PR.
4. Keep documentation under `docs/` updated alongside schema or API changes.

---

## License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for full terms.

---

## Author

**parvezrepository**
- GitHub: [@parvezrepository](https://github.com/parvezrepository)
- Repository: [parvezrepository/TrxVerified](https://github.com/parvezrepository/TrxVerified)
- Live Console: [trx-verified.vercel.app](https://trx-verified.vercel.app)
