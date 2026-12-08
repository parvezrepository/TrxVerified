-- Non-production seed data for local development & testing
INSERT INTO projects (project_name, project_code, description, is_active)
VALUES
  ('University Annual Fest 2026', 'UNIV_FEST_2026', 'Registration and merch payments', TRUE),
  ('General Service Payments', 'GENERAL_SERVICE', 'Universal default collection project', TRUE)
ON CONFLICT (project_code) DO NOTHING;

INSERT INTO receiving_accounts (provider, account_alias, account_identifier_masked, currency, project_id, is_active)
SELECT
  'BKASH',
  'Primary Organization bKash',
  '****0001',
  'BDT',
  id,
  TRUE
FROM projects
WHERE project_code = 'GENERAL_SERVICE'
ON CONFLICT DO NOTHING;
