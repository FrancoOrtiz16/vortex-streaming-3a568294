-- get_active_profile_buyer_breakdown_by_email() contaba un ítem de combo
-- como "activo" mirando el status del combo PADRE (cs.status = 'active').
-- Ahora que combo_subscription_items tiene su propio status (ver
-- 20260904020000_combo_item_status.sql), un ítem marcado individualmente
-- como "esperando_reposicion"/"cancelled" debe dejar de contar como perfil
-- activo de ESE servicio puntual, aunque el combo padre siga activo.
--
-- Único cambio real: el WHERE del CTE active_combo_items pasa de mirar
-- cs.status (padre) a ci.status (el propio ítem). El resto de la función
-- queda idéntico a como se dejó en
-- 20260903010000_provider_costs_reliable_linking.sql.

CREATE OR REPLACE FUNCTION public.get_active_profile_buyer_breakdown_by_email(p_emails text[])
RETURNS TABLE(
  account_email text,
  reseller_active_count bigint,
  client_active_count bigint,
  reseller_priced_count bigint,
  client_priced_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;

  RETURN QUERY
  WITH latest_payment AS (
    SELECT DISTINCT ON (p.subscription_id) p.subscription_id, p.amount
    FROM public.payment_history p
    WHERE p.status = 'approved' AND p.subscription_id IS NOT NULL
    ORDER BY p.subscription_id, p.created_at DESC
  ),
  active_subs AS (
    SELECT
      lower(trim(public._try_decrypt_legacy(s.credential_email, _enc_key))) AS decrypted_email,
      public.has_role(s.user_id, 'reseller') AS is_reseller,
      (lp.amount IS NOT NULL) AS is_priced
    FROM public.subscriptions s
    LEFT JOIN latest_payment lp ON lp.subscription_id = s.id
    WHERE s.status = 'active' AND s.credential_email IS NOT NULL
  ),
  active_combo_items AS (
    SELECT
      lower(trim(public._try_decrypt_legacy(ci.credential_email, _enc_key))) AS decrypted_email,
      public.has_role(cs.user_id, 'reseller') AS is_reseller,
      false AS is_priced
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    WHERE ci.status = 'active' AND ci.credential_email IS NOT NULL
  ),
  all_active AS (
    SELECT decrypted_email, is_reseller, is_priced FROM active_subs
    UNION ALL
    SELECT decrypted_email, is_reseller, is_priced FROM active_combo_items
  )
  SELECT
    e.email,
    COUNT(*) FILTER (WHERE a.is_reseller),
    COUNT(*) FILTER (WHERE NOT a.is_reseller),
    COUNT(*) FILTER (WHERE a.is_reseller AND a.is_priced),
    COUNT(*) FILTER (WHERE NOT a.is_reseller AND a.is_priced)
  FROM unnest(p_emails) AS e(email)
  LEFT JOIN all_active a ON a.decrypted_email = lower(trim(e.email))
  GROUP BY e.email;
END;
$function$;
