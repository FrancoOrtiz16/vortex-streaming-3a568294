-- get_active_profile_counts_by_email() solo contaba perfiles activos a partir de
-- subscriptions.credential_email, así que cuando la cuenta de un servicio tipo
-- "Cuenta completa" (en provider_costs) se usa dentro de un combo (guardado en
-- combo_subscription_items, con su propio credential_email cifrado y su propia
-- suscripción padre en subscriptions), ese uso era invisible en "Costos de
-- Proveedor": "Perfiles activos" salía de menos y "Perfiles libres" de más.
-- Mismo fix ya aplicado a get_provider_stock() en
-- 20260813120000_include_combo_items_in_provider_stock.sql: se suma el conteo
-- de combo_subscription_items cuyo credential_email coincide con la cuenta y
-- cuya suscripción padre (combo) está activa.

CREATE OR REPLACE FUNCTION public.get_active_profile_counts_by_email(p_emails text[])
RETURNS TABLE(account_email text, active_count bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  WITH active_subs AS (
    SELECT lower(trim(public._try_decrypt_legacy(s.credential_email, _enc_key))) AS decrypted_email
    FROM subscriptions s
    WHERE s.status = 'active'
      AND s.credential_email IS NOT NULL
  ),
  active_combo_items AS (
    SELECT lower(trim(public._try_decrypt_legacy(ci.credential_email, _enc_key))) AS decrypted_email
    FROM combo_subscription_items ci
    JOIN subscriptions cs ON cs.id = ci.subscription_id
    WHERE cs.status = 'active'
      AND ci.credential_email IS NOT NULL
  ),
  all_active AS (
    SELECT decrypted_email FROM active_subs
    UNION ALL
    SELECT decrypted_email FROM active_combo_items
  )
  SELECT e.email AS account_email, COUNT(a.decrypted_email) AS active_count
  FROM unnest(p_emails) AS e(email)
  LEFT JOIN all_active a ON a.decrypted_email = lower(trim(e.email))
  GROUP BY e.email;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_active_profile_counts_by_email(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_profile_counts_by_email(text[]) TO authenticated;
