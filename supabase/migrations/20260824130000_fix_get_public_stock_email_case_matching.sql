-- Fix de 20260824120000_fix_public_stock_pending_and_combo_usage.sql: la
-- comparación de email en individual_usage/combo_usage usaba `=` directo
-- entre el email desencriptado y el de provider_accounts, sin normalizar
-- mayúsculas/espacios como sí hace el resto del sistema (get_provider_stock,
-- y la propia pending_by_name de esta misma función). Cualquier diferencia
-- de case o un espacio de más hacía fallar el match en silencio: el "usado"
-- salía en 0 aunque hubiera credenciales ya asignadas, mostrando cupo
-- lleno en cuentas que en la práctica ya estaban sobrevendidas.
CREATE OR REPLACE FUNCTION public.get_public_stock()
RETURNS TABLE(service_name text, profiles_available bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
  WITH capacity AS (
    SELECT pa.id, pa.service_name, pa.total_profiles, pa.credential_email
    FROM public.provider_accounts pa
    WHERE pa.is_active = true
  ),
  individual_matches AS (
    SELECT s.id, s.credential_email
    FROM public.subscriptions s
    WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
      AND s.credential_email IS NOT NULL
  ),
  combo_matches AS (
    SELECT ci.id, ci.credential_email
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')
      AND ci.credential_email IS NOT NULL
  ),
  individual_usage AS (
    SELECT c.id, count(m.id) AS used
    FROM capacity c
    LEFT JOIN individual_matches m
      ON lower(btrim(public._try_decrypt_legacy(m.credential_email, private.enc_key()))) = lower(btrim(c.credential_email))
    GROUP BY c.id
  ),
  combo_usage AS (
    SELECT c.id, count(m.id) AS used
    FROM capacity c
    LEFT JOIN combo_matches m
      ON lower(btrim(public._try_decrypt_legacy(m.credential_email, private.enc_key()))) = lower(btrim(c.credential_email))
    GROUP BY c.id
  ),
  by_name AS (
    SELECT
      c.service_name,
      sum(c.total_profiles) AS total_profiles,
      sum(coalesce(iu.used, 0)) AS individual_used,
      sum(coalesce(cu.used, 0)) AS combo_used
    FROM capacity c
    LEFT JOIN individual_usage iu ON iu.id = c.id
    LEFT JOIN combo_usage cu ON cu.id = c.id
    GROUP BY c.service_name
  ),
  pending_individual AS (
    SELECT s.service_name, count(*) AS pending_count
    FROM public.subscriptions s
    LEFT JOIN public.services sv ON sv.id = s.service_id
    WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
      AND s.credential_email IS NULL
      AND (
        sv.account_type IS NULL
        OR lower(sv.account_type) LIKE '%perfil%'
        OR lower(sv.account_type) LIKE '%pantalla%'
      )
    GROUP BY s.service_name
  ),
  pending_combo AS (
    SELECT ci.service_name, count(*) AS pending_count
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    LEFT JOIN public.services sv ON sv.id = ci.service_id
    WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')
      AND ci.credential_email IS NULL
      AND (
        sv.account_type IS NULL
        OR lower(sv.account_type) LIKE '%perfil%'
        OR lower(sv.account_type) LIKE '%pantalla%'
      )
    GROUP BY ci.service_name
  ),
  pending_by_name AS (
    SELECT service_name, sum(pending_count) AS pending_count
    FROM (
      SELECT * FROM pending_individual
      UNION ALL
      SELECT * FROM pending_combo
    ) p
    GROUP BY service_name
  )
  SELECT
    bn.service_name,
    bn.total_profiles - bn.individual_used - bn.combo_used - coalesce(pn.pending_count, 0) AS profiles_available
  FROM by_name bn
  LEFT JOIN pending_by_name pn
    ON lower(btrim(pn.service_name)) = lower(btrim(bn.service_name));
$function$;
