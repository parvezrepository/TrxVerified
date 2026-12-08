# TRXVERIFIED — API Contracts

## 1. Standard Response Envelope & Conventions
- **Content-Type:** `application/json`
- **Monetary Amounts:** Normalized server-side to integer minor units (`BIGINT` poisha). Request payloads accept either integer `amountMinor` or decimal string/number `amount` (parsed without IEEE-754 floating-point drift).
- **Response Envelope:**
  ```json
  {
    "success": true,
    "data": {},
    "error": null,
    "meta": {
      "requestId": "req_01J...",
      "timestamp": "2026-12-08T14:30:00.000Z"
    }
  }
  ```
- **Error Envelope:**
  ```json
  {
    "success": false,
    "data": null,
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Human-readable description",
      "details": {}
    },
    "meta": {
      "requestId": "req_01J...",
      "timestamp": "2026-12-08T14:30:00.000Z"
    }
  }
  ```

---

## 2. Core Endpoints

### 2.1 `POST /api/submissions`
- **Caller:** Google Apps Script (`onFormSubmit` trigger / retry worker)
- **Auth:** `X-Apps-Script-Timestamp` (epoch ms, max 5 min skew) + `X-Apps-Script-Signature` (HMAC-SHA256 of `<timestamp>.<rawBody>` using `APPS_SCRIPT_WEBHOOK_SECRET`)
- **Idempotency:** Keyed by `submissionId`. Replays return `200 OK` with the existing record instead of creating duplicates.
- **Request Body:**
  ```json
  {
    "submissionId": "SUB-20261208-A1B2C3D4",
    "projectCode": "UNIV_FEST_2026",
    "orderReference": "ORD-1001",
    "name": "Rahim Uddin",
    "email": "rahim@example.com",
    "customerPhone": "01712345678",
    "customerIdentifier": "2023-1-60-001",
    "senderNumber": "+8801712345678",
    "provider": "BKASH",
    "submittedTrxId": "BKA9X12MNO",
    "submittedAmount": "500.00",
    "claimedReceiverAccount": "01800000001",
    "purpose": "Event Registration",
    "screenshotUrl": "https://drive.google.com/...",
    "googleSheetId": "1AbCdEf...",
    "googleSheetTab": "Form Responses",
    "googleSheetRowReference": "row_14",
    "submittedAt": "2026-12-08T14:25:00.000Z",
    "formResponseRaw": {}
  }
  ```
- **Responses:** `201 Created` (new), `200 OK` (idempotent replay), `400 Bad Request`, `401 Unauthorized`.

### 2.2 `POST /api/incoming-transactions`
- **Caller:** Authorized Android Notification Receiver APK (or manual statement import)
- **Auth:** `Authorization: Bearer <device_token>` + `X-Device-Id: <device_id>` validated against hashed `receiving_devices.token_hash` where `is_active = true`.
- **Idempotency:** Keyed by `eventId` AND `(provider, receivingAccountId, normalized trxId)`. Replays return `200 OK` without duplicating rows.
- **Request Body:**
  ```json
  {
    "eventId": "EVT-DEV01-1733667900-9f8e7d",
    "provider": "BKASH",
    "trxId": "BKA9X12MNO",
    "senderNumber": "01712345678",
    "receivedAmount": "500.00",
    "currency": "BDT",
    "receivingAccountAlias": "Club bKash Merchant",
    "transactionTimestamp": "2026-12-08T14:24:30.000Z",
    "sourceType": "ANDROID_NOTIFICATION",
    "parserVersion": "bkash-v1.0.0",
    "parsingConfidence": 0.98
  }
  ```
- **Responses:** `201 Created`, `200 OK` (idempotent replay), `400 Bad Request`, `401 Unauthorized`, `403 Forbidden` (inactive device).

### 2.3 `POST /api/matching/run`
- **Caller:** Admin Dashboard (`Supabase JWT`) or internal server trigger
- **Request Body:** `{ "submissionId"?: "uuid", "incomingTransactionId"?: "uuid", "mode": "SINGLE" | "SWEEP_PENDING" }`
- **Responses:** `200 OK` with summary counts (`processed`, `verified`, `needsReview`, `duplicate`, `stillPending`).

### 2.4 `GET /api/submissions`
- **Caller:** Admin Dashboard (`Supabase JWT`)
- **Query Params:** `q` (name/email/sender/trxId), `provider`, `projectId`, `status`, `from`, `to`, `page`, `limit`
- **Responses:** `200 OK` with paginated `items` and `pagination`.

### 2.5 `GET /api/incoming-transactions`
- **Caller:** Admin Dashboard (`Supabase JWT`)
- **Query Params:** `q`, `provider`, `matchStatus`, `receivingAccountId`, `from`, `to`, `page`, `limit`
- **Responses:** `200 OK` with paginated `items` and `pagination`.

### 2.6 `GET /api/verifications`
- **Caller:** Admin Dashboard (`Supabase JWT`)
- **Query Params:** `submissionId`, `incomingTransactionId`, `status`, `page`, `limit`
- **Responses:** `200 OK` with verification history joined to submission & incoming transaction metadata.

### 2.7 `GET /api/dashboard/summary`
- **Caller:** Admin Dashboard (`Supabase JWT`)
- **Query Params:** `projectId` (optional)
- **Responses:** `200 OK` with counts (`totalOrders`, `totalSubmissions`, `totalIncoming`, `verified`, `pending`, `needsReview`, `duplicate`, `unmatched`, `rejected`) and minor-unit financial totals (`totalExpectedMinor`, `totalVerifiedMinor`, `totalDueMinor`, `partiallyPaidMinor`, `overpaidMinor`).

### 2.8 `GET /api/sync/status`
- **Caller:** Admin Dashboard (`Supabase JWT`)
- **Responses:** `200 OK` with `syncJobs` summary counts, recent failures, and DB-vs-Sheets reconciliation status.

### 2.9 `POST /api/admin/verifications/:id/resolve`
- **Caller:** Admin Dashboard (`Supabase JWT`, `admin` or `reviewer` role)
- **Request Body:**
  ```json
  {
    "action": "CONFIRM" | "REJECT" | "MARK_NEEDS_REVIEW" | "RESOLVE_DUPLICATE" | "RERUN_MATCH",
    "reason": "Mandatory explanation for audit log",
    "incomingTransactionId": "optional-uuid-when-linking-manually",
    "verifiedAmount": "optional-decimal-string-or-minor-units"
  }
  ```
- **Behavior:** Updates `verification_records`, `payment_submissions`, `incoming_transactions`, recalculates `payment_orders`, appends immutable `audit_logs`, and queues/triggers Google Sheets sync. Never modifies original Form response fields.

---

## 3. Supporting Admin Endpoints
- `GET/POST/PATCH /api/admin/projects` — Project configuration
- `GET/POST/PATCH /api/admin/receiving-accounts` — Receiving account configuration (masked identifiers only)
- `GET/POST/PATCH /api/admin/orders` — Payment orders CRUD
- `GET/POST/PATCH /api/admin/devices` — Register & toggle authorized Android devices (returns plaintext token **once** on creation; stores SHA-256 hash only)
- `POST /api/sync/retry` — Safely retry `FAILED` / `PENDING_SYNC` Google Sheets jobs
- `GET /api/admin/reports/export` — Export filtered reconciliation & payment reports (`format=csv|xlsx`)
