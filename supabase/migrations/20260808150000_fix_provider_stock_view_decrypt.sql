-- Corrige provider_stock: usaba pgp_sym_decrypt directo sobre
-- subscriptions.credential_email, que lanza excepción ante cualquier
-- correo legacy guardado sin cifrar. Un solo registro así hacía fallar
-- la vista COMPLETA, dejando el stock desincronizado (0 perfiles
-- vinculados / 0 usados en todas las cuentas, sin importar la real).
-- Se reemplaza por _try_decrypt_legacy, el mismo helper que ya
-- soluciona esto en get_active_profile_counts_by_email
-- (20260807210000) y resync_provider_password (20260708120000), que
-- tolera correos legacy sin cifrar en vez de lanzar excepción.

CREATE OR REPLACE VIEW public.provider_stock AS
SELECT
  pa.id,
  pa.service_name,
  pa.credential_email,
  pa.total_profiles,
  pa.is_active,
  pa.expiry_date,
  count(s.id) FILTER (WHERE s.status = 'active'::text) AS profiles_used,
  pa.total_profiles - count(s.id) FILTER (WHERE s.status = 'active'::text) AS profiles_available
FROM provider_accounts pa
LEFT JOIN subscriptions s
  ON s.credential_email IS NOT NULL
  AND lower(trim(public._try_decrypt_legacy(s.credential_email, private.enc_key()))) = lower(trim(pa.credential_email))
GROUP BY pa.id;
