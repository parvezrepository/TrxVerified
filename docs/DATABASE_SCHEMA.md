# TRXVERIFIED — Authoritative Database Schema

> **Database Engine:** PostgreSQL (Supabase)  
> **Monetary Convention:** All monetary columns (`total_amount`, `verified_amount`, `due_amount`, `submitted_amount`, `received_amount`) are stored as **`BIGINT` integer minor units** (e.g., BDT poisha: `500.00 BDT` = `50000`).

---

## 1. Enumerated Types

| Enum Name | Allowed Values |
|---|---|
| `verification_status` | `PENDING`, `VERIFIED`, `NEEDS_REVIEW`, `REJECTED`, `DUPLICATE`, `UNMATCHED` |
| `order_payment_status` | `UNPAID`, `PARTIALLY_PAID`, `PAID`, `OVERPAID`, `REFUND_PENDING`, `REFUNDED` |
| `sync_status` | `PENDING_SYNC`, `SYNCING`, `SYNCED`, `FAILED` |

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    projects ||--o{ receiving_accounts : "owns (nullable)"
    projects ||--o{ payment_orders : "groups"
    projects ||--o{ payment_submissions : "collects"
    receiving_accounts ||--o{ incoming_transactions : "receives"
    receiving_accounts ||--o{ receiving_devices : "authorizes"
    payment_orders ||--o{ payment_submissions : "links (nullable)"
    payment_submissions ||--o{ verification_records : "evaluated_in"
    incoming_transactions ||--o{ verification_records : "matched_in"

    projects {
        uuid id PK
        text project_name
        text project_code UK
        text description
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }
    receiving_accounts {
        uuid id PK
        text provider
        text account_alias
        text account_identifier_masked
        text currency
        uuid project_id FK
        boolean is_active
        timestamptz created_at
    }
    receiving_devices {
        uuid id PK
        text device_id UK
        text device_name
        text token_hash
        uuid receiving_account_id FK
        boolean is_active
        timestamptz last_seen_at
        timestamptz created_at
    }
    payment_orders {
        uuid id PK
        text order_reference UK
        uuid project_id FK
        text customer_name
        text customer_email
        text customer_phone
        text customer_identifier
        bigint total_amount
        bigint verified_amount
        bigint due_amount
        order_payment_status payment_status
        timestamptz created_at
        timestamptz updated_at
    }
    payment_submissions {
        uuid id PK
        text submission_id UK
        uuid order_id FK
        uuid project_id FK
        text name
        text email
        text customer_phone
        text sender_number
        text provider
        text submitted_trx_id
        bigint submitted_amount
        text claimed_receiver_account
        jsonb form_response_raw
        text google_sheet_id
        text google_sheet_tab
        text google_sheet_row_reference
        verification_status verification_status
        sync_status synchronization_status
        timestamptz submitted_at
        timestamptz created_at
        timestamptz updated_at
    }
    incoming_transactions {
        uuid id PK
        text event_id UK
        text provider
        text trx_id
        text sender_number
        bigint received_amount
        text currency
        uuid receiving_account_id FK
        timestamptz transaction_timestamp
        text source_type
        text parser_version
        numeric parsing_confidence
        verification_status match_status
        timestamptz received_at
        timestamptz created_at
    }
    verification_records {
        uuid id PK
        uuid submission_id FK
        uuid incoming_transaction_id FK
        verification_status match_status
        boolean trx_match
        boolean sender_match
        boolean amount_match
        boolean provider_match
        boolean receiver_match
        text verification_method
        text verification_reason
        bigint verified_amount
        timestamptz verified_at
        timestamptz created_at
    }
    audit_logs {
        uuid id PK
        text entity_type
        text entity_id
        text previous_status
        text new_status
        text action
        text actor_type
        text actor_id
        text reason
        timestamptz created_at
    }
    sync_jobs {
        uuid id PK
        text source_type
        text source_id
        text destination
        text operation
        sync_status sync_status
        integer retry_count
        text last_error
        timestamptz next_retry_at
        timestamptz created_at
        timestamptz updated_at
    }
```

---

## 3. Critical Constraints & Indexes
1. **Immutable Submission ID:** `payment_submissions.submission_id` has a `UNIQUE` index.
2. **Idempotent Notification Event ID:** `incoming_transactions.event_id` has a `UNIQUE` index.
3. **Null-Safe Incoming TRX Uniqueness:**
   ```sql
   CREATE UNIQUE INDEX uq_incoming_provider_account_trx
     ON incoming_transactions (
       provider,
       COALESCE(receiving_account_id, '00000000-0000-0000-0000-000000000000'::uuid),
       trx_id
     )
     WHERE trx_id IS NOT NULL AND trx_id <> '';
   ```
4. **Single-Use Verified Transaction Lock:**
   ```sql
   CREATE UNIQUE INDEX uq_single_verified_incoming_tx
     ON verification_records (incoming_transaction_id)
     WHERE match_status = 'VERIFIED' AND incoming_transaction_id IS NOT NULL;
   ```
5. **Query Performance Indexes:**
   - `payment_submissions(provider, submitted_trx_id)`
   - `payment_submissions(verification_status, project_id)`
   - `incoming_transactions(provider, trx_id)`
   - `incoming_transactions(match_status)`
   - `sync_jobs(sync_status, next_retry_at)`
   - `audit_logs(entity_type, entity_id, created_at DESC)`

---

## 4. Row Level Security (RLS)
- RLS is enabled on **all** tables.
- Unauthenticated (`anon`) and non-admin roles have **zero** direct table access.
- Authenticated Admins (`app_metadata.role IN ('admin', 'reviewer')`) are granted scoped read/write access via explicit RLS policies; backend workers use the server-only service role after verifying cryptographic signatures or Supabase Auth sessions.
