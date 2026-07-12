-- Migración de corrección de documentación — 2026-07-12
-- Esta migración NO cambia nada en la base de datos real; su único 
-- propósito es que el historial de archivos de migración refleje 
-- fielmente el estado actual, ya que se detectaron 4 casos donde 
-- migraciones anteriores no coinciden con la realidad (cambios 
-- aplicados en producción sin quedar documentados).

-- 1. provider_stock: la vista real ya compara credential_email 
-- descifrado (no texto plano como decía la migración original de 
-- 20260620). Se re-declara aquí tal cual existe hoy, sin cambios reales:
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
  AND pgp_sym_decrypt(decode(s.credential_email, 'base64'::text), 'c1769208194a52bdcfdcf560ee1ac5c58610b9378b3c68dd8095f1817f18c76a'::text) = pa.credential_email
GROUP BY pa.id;

-- 2. NOTA (no ejecutable, solo documentación): la tabla `notifications` 
-- definida en 20260506_add_notifications_to_subscriptions.sql NUNCA 
-- se creó realmente. No se recrea aquí porque no está en uso por 
-- ningún código del frontend — se documenta como migración fantasma 
-- descartada.

-- 3. NOTA (no ejecutable, solo documentación): payment_history no 
-- tiene ningún CHECK constraint sobre la columna status (confirmado 
-- 2026-07-12). El CHECK definido en 
-- 20260403211752_add_service_id_payment_history.sql nunca se aplicó 
-- realmente. Status es texto libre hoy (valores reales en uso: 
-- 'pending_approval', 'approved').

-- 4. NOTA (no ejecutable, solo documentación): get_subscription_credentials 
-- y set_subscription_credentials usan hoy la llave real 
-- 'c1769208194a52bdcfdcf560ee1ac5c58610b9378b3c68dd8095f1817f18c76a' 
-- con SET search_path TO 'public', 'extensions' — distinto a la 
-- versión con llave de respaldo hardcodeada en 
-- 20260502165608_...sql. Si necesitas el DDL exacto vigente, 
-- consúltalo con: SELECT pg_get_functiondef(oid) FROM pg_proc WHERE 
-- proname IN ('get_subscription_credentials', 'set_subscription_credentials');
