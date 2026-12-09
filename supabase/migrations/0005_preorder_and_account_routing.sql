-- TRXVERIFIED Migration 0005: Pre-Order Quantity, Strict Account Routing, Sheet Binding & Order Cancel
-- Additive migration preserving all existing data and 0001-0004 invariants.

ALTER TYPE order_payment_status ADD VALUE IF NOT EXISTS 'CANCELLED';

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS strict_receiver_match BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS google_sheet_id TEXT,
  ADD COLUMN IF NOT EXISTS google_sheet_tab TEXT;

ALTER TABLE payment_submissions
  ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  ADD COLUMN IF NOT EXISTS unit_amount BIGINT CHECK (unit_amount IS NULL OR unit_amount >= 0);
