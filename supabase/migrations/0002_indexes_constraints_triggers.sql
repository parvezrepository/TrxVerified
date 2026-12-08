-- TRXVERIFIED Phase 1 Migration 0002: Unique Constraints, Indexes, and Triggers

-- Null-safe uniqueness for provider + receiving_account + normalized TRX ID
CREATE UNIQUE INDEX uq_incoming_provider_account_trx
  ON incoming_transactions (
    provider,
    COALESCE(receiving_account_id, '00000000-0000-0000-0000-000000000000'::uuid),
    trx_id
  )
  WHERE trx_id IS NOT NULL AND trx_id <> '';

-- Database-level guarantee: a single incoming transaction can never confirm two submissions
CREATE UNIQUE INDEX uq_single_verified_incoming_tx
  ON verification_records (incoming_transaction_id)
  WHERE match_status = 'VERIFIED' AND incoming_transaction_id IS NOT NULL;

-- Lookup & filtering indexes
CREATE INDEX idx_receiving_accounts_project ON receiving_accounts(project_id);
CREATE INDEX idx_payment_orders_project_status ON payment_orders(project_id, payment_status);
CREATE INDEX idx_submissions_provider_trx ON payment_submissions(provider, submitted_trx_id);
CREATE INDEX idx_submissions_status_project ON payment_submissions(verification_status, project_id);
CREATE INDEX idx_submissions_order ON payment_submissions(order_id);
CREATE INDEX idx_submissions_submitted_at ON payment_submissions(submitted_at DESC);
CREATE INDEX idx_incoming_provider_trx ON incoming_transactions(provider, trx_id);
CREATE INDEX idx_incoming_match_status ON incoming_transactions(match_status);
CREATE INDEX idx_incoming_received_at ON incoming_transactions(received_at DESC);
CREATE INDEX idx_verification_submission ON verification_records(submission_id, created_at DESC);
CREATE INDEX idx_verification_incoming ON verification_records(incoming_transaction_id);
CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX idx_sync_jobs_status_retry ON sync_jobs(sync_status, next_retry_at);

-- Generic updated_at trigger
CREATE OR REPLACE FUNCTION set_updated_at_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp();

CREATE TRIGGER trg_payment_orders_updated_at
  BEFORE UPDATE ON payment_orders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp();

CREATE TRIGGER trg_payment_submissions_updated_at
  BEFORE UPDATE ON payment_submissions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp();

CREATE TRIGGER trg_sync_jobs_updated_at
  BEFORE UPDATE ON sync_jobs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp();
