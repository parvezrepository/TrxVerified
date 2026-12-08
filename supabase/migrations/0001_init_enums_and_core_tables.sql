-- TRXVERIFIED Phase 1 Migration 0001: Enums and Core Tables
-- Authoritative PostgreSQL schema. All monetary values stored in BIGINT minor units (e.g. poisha).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Canonical status enums
CREATE TYPE verification_status AS ENUM (
  'PENDING',
  'VERIFIED',
  'NEEDS_REVIEW',
  'REJECTED',
  'DUPLICATE',
  'UNMATCHED'
);

CREATE TYPE order_payment_status AS ENUM (
  'UNPAID',
  'PARTIALLY_PAID',
  'PAID',
  'OVERPAID',
  'REFUND_PENDING',
  'REFUNDED'
);

CREATE TYPE sync_status AS ENUM (
  'PENDING_SYNC',
  'SYNCING',
  'SYNCED',
  'FAILED'
);

-- A. projects
CREATE TABLE projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name TEXT NOT NULL,
  project_code TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- B. receiving_accounts (masked identifiers only; never PINs or passwords)
CREATE TABLE receiving_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL,
  account_alias TEXT NOT NULL,
  account_identifier_masked TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'BDT',
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Supporting table: authorized Android receiving devices (stores SHA-256 token hash only)
CREATE TABLE receiving_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id TEXT NOT NULL UNIQUE,
  device_name TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  receiving_account_id UUID REFERENCES receiving_accounts(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Supporting table: Admin RBAC profiles linked to Supabase auth.users
CREATE TABLE admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'reviewer', 'viewer')) DEFAULT 'viewer',
  full_name TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- C. payment_orders
CREATE TABLE payment_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_reference TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  customer_name TEXT NOT NULL,
  customer_email TEXT,
  customer_phone TEXT,
  customer_identifier TEXT,
  total_amount BIGINT NOT NULL CHECK (total_amount >= 0),
  verified_amount BIGINT NOT NULL DEFAULT 0 CHECK (verified_amount >= 0),
  due_amount BIGINT NOT NULL DEFAULT 0,
  payment_status order_payment_status NOT NULL DEFAULT 'UNPAID',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- D. payment_submissions
CREATE TABLE payment_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id TEXT NOT NULL UNIQUE,
  order_id UUID REFERENCES payment_orders(id) ON DELETE SET NULL,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  email TEXT,
  customer_phone TEXT,
  customer_identifier TEXT,
  sender_number TEXT,
  provider TEXT NOT NULL,
  submitted_trx_id TEXT NOT NULL,
  submitted_amount BIGINT NOT NULL CHECK (submitted_amount >= 0),
  claimed_receiver_account TEXT,
  purpose TEXT,
  screenshot_url TEXT,
  form_response_raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  google_sheet_id TEXT,
  google_sheet_tab TEXT,
  google_sheet_row_reference TEXT,
  verification_status verification_status NOT NULL DEFAULT 'PENDING',
  synchronization_status sync_status NOT NULL DEFAULT 'PENDING_SYNC',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- E. incoming_transactions
CREATE TABLE incoming_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL,
  trx_id TEXT,
  sender_number TEXT,
  received_amount BIGINT CHECK (received_amount IS NULL OR received_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'BDT',
  receiving_account_id UUID REFERENCES receiving_accounts(id) ON DELETE SET NULL,
  transaction_timestamp TIMESTAMPTZ,
  source_type TEXT NOT NULL DEFAULT 'ANDROID_NOTIFICATION',
  parser_version TEXT,
  parsing_confidence NUMERIC(4, 3) CHECK (parsing_confidence IS NULL OR (parsing_confidence >= 0 AND parsing_confidence <= 1)),
  match_status verification_status NOT NULL DEFAULT 'UNMATCHED',
  raw_notification_redacted TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- F. verification_records
CREATE TABLE verification_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES payment_submissions(id) ON DELETE CASCADE,
  incoming_transaction_id UUID REFERENCES incoming_transactions(id) ON DELETE SET NULL,
  match_status verification_status NOT NULL,
  trx_match BOOLEAN NOT NULL DEFAULT FALSE,
  sender_match BOOLEAN NOT NULL DEFAULT FALSE,
  amount_match BOOLEAN NOT NULL DEFAULT FALSE,
  provider_match BOOLEAN NOT NULL DEFAULT FALSE,
  receiver_match BOOLEAN NOT NULL DEFAULT FALSE,
  verification_method TEXT NOT NULL,
  verification_reason TEXT NOT NULL,
  verified_amount BIGINT NOT NULL DEFAULT 0 CHECK (verified_amount >= 0),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- G. audit_logs (append-only)
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- H. sync_jobs
CREATE TABLE sync_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  destination TEXT NOT NULL DEFAULT 'GOOGLE_SHEETS',
  operation TEXT NOT NULL,
  sync_status sync_status NOT NULL DEFAULT 'PENDING_SYNC',
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  last_error TEXT,
  next_retry_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
