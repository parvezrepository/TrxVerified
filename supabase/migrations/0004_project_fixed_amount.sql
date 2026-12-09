-- TRXVERIFIED Migration 0004: Optional Project-Level Fixed Amount & Payment Instructions
-- Enables projects (e.g. T-shirt pre-orders, event tickets) to enforce an exact fixed payment
-- amount in minor units (poisha) and store Send Money number / payment instructions.

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS fixed_amount BIGINT CHECK (fixed_amount IS NULL OR fixed_amount >= 0),
  ADD COLUMN IF NOT EXISTS payment_instructions TEXT;
