-- TRXVERIFIED Phase 1 Migration 0003: Row Level Security (RLS)
-- Deny-by-default for anonymous/public callers. Authenticated Admins only.

ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE receiving_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE receiving_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE incoming_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_jobs ENABLE ROW LEVEL SECURITY;

-- Helper functions evaluated against auth.uid()
CREATE OR REPLACE FUNCTION is_active_admin_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM admin_users
    WHERE user_id = auth.uid()
      AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION is_admin_or_reviewer()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM admin_users
    WHERE user_id = auth.uid()
      AND is_active = TRUE
      AND role IN ('admin', 'reviewer')
  );
$$;

-- Read access for active authenticated admin users
CREATE POLICY "Admins read projects" ON projects FOR SELECT USING (is_active_admin_user());
CREATE POLICY "Admins manage projects" ON projects FOR ALL USING (is_admin_or_reviewer()) WITH CHECK (is_admin_or_reviewer());

CREATE POLICY "Admins read receiving_accounts" ON receiving_accounts FOR SELECT USING (is_active_admin_user());
CREATE POLICY "Admins manage receiving_accounts" ON receiving_accounts FOR ALL USING (is_admin_or_reviewer()) WITH CHECK (is_admin_or_reviewer());

CREATE POLICY "Admins read receiving_devices" ON receiving_devices FOR SELECT USING (is_active_admin_user());
CREATE POLICY "Admins manage receiving_devices" ON receiving_devices FOR ALL USING (is_admin_or_reviewer()) WITH CHECK (is_admin_or_reviewer());

CREATE POLICY "Admins read self profile" ON admin_users FOR SELECT USING (auth.uid() = user_id OR is_admin_or_reviewer());

CREATE POLICY "Admins read orders" ON payment_orders FOR SELECT USING (is_active_admin_user());
CREATE POLICY "Admins manage orders" ON payment_orders FOR ALL USING (is_admin_or_reviewer()) WITH CHECK (is_admin_or_reviewer());

CREATE POLICY "Admins read submissions" ON payment_submissions FOR SELECT USING (is_active_admin_user());
CREATE POLICY "Admins manage submissions" ON payment_submissions FOR ALL USING (is_admin_or_reviewer()) WITH CHECK (is_admin_or_reviewer());

CREATE POLICY "Admins read incoming_transactions" ON incoming_transactions FOR SELECT USING (is_active_admin_user());
CREATE POLICY "Admins manage incoming_transactions" ON incoming_transactions FOR ALL USING (is_admin_or_reviewer()) WITH CHECK (is_admin_or_reviewer());

CREATE POLICY "Admins read verification_records" ON verification_records FOR SELECT USING (is_active_admin_user());
CREATE POLICY "Admins manage verification_records" ON verification_records FOR ALL USING (is_admin_or_reviewer()) WITH CHECK (is_admin_or_reviewer());

-- Audit logs are read/insert only; never updated or deleted through RLS
CREATE POLICY "Admins read audit_logs" ON audit_logs FOR SELECT USING (is_active_admin_user());
CREATE POLICY "Admins append audit_logs" ON audit_logs FOR INSERT WITH CHECK (is_admin_or_reviewer());

CREATE POLICY "Admins read sync_jobs" ON sync_jobs FOR SELECT USING (is_active_admin_user());
CREATE POLICY "Admins manage sync_jobs" ON sync_jobs FOR ALL USING (is_admin_or_reviewer()) WITH CHECK (is_admin_or_reviewer());
