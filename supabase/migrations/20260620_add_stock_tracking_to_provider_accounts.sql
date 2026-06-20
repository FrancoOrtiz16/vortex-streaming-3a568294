ALTER TABLE provider_accounts 
ADD COLUMN total_profiles INTEGER NOT NULL DEFAULT 1;

CREATE OR REPLACE VIEW provider_stock AS
SELECT 
  pa.id,
  pa.service_name,
  pa.credential_email,
  pa.total_profiles,
  pa.is_active,
  pa.expiry_date,
  COUNT(s.id) FILTER (WHERE s.status = 'active') AS profiles_used,
  pa.total_profiles - COUNT(s.id) FILTER (WHERE s.status = 'active') AS profiles_available
FROM provider_accounts pa
LEFT JOIN subscriptions s ON s.credential_email = pa.credential_email
GROUP BY pa.id;
