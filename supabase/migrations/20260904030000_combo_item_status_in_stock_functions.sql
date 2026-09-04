-- Con el status propio por ítem de combo (ver 20260904020000_combo_item_status.sql),
-- estas 3 funciones todavía deciden "¿este ítem de combo cuenta como
-- ocupado/activo?" mirando el status del combo PADRE (cs.status/s.status,
-- vía join combo_subscription_items.subscription_id = subscriptions.id).
-- Un ítem marcado individualmente como "esperando_reposicion"/"cancelled"
-- debe dejar de contar como cupo ocupado de ESE servicio puntual, y dejar
-- de recibir contraseña nueva en el resync, aunque el combo padre siga
-- activo.
--
-- Cambio mecánico en las 3: donde antes decía cs.status/s.status (el
-- padre) para decidir sobre un ítem de combo, ahora dice ci.status (el
-- propio ítem). Todo lo demás queda idéntico a la definición actual en
-- producción (confirmada vía pg_get_functiondef antes de escribir esta
-- migración, para no romper nada a ciegas).

CREATE OR REPLACE FUNCTION public.get_provider_stock()
 RETURNS TABLE(id uuid, service_name text, credential_email text, total_profiles integer, is_active boolean, expiry_date date, force_available boolean, extra_profile_target_service text, extra_profile_email_1 text, extra_profile_email_2 text, profiles_used bigint, profiles_available bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
 WITH decrypted_accounts AS (
   SELECT pa.id, pa.service_name, public._try_decrypt_legacy(pa.credential_email, private.enc_key()) AS credential_email, pa.total_profiles, pa.is_active, pa.expiry_date, pa.force_available, pa.extra_profile_target_service, pa.extra_profile_email_1, pa.extra_profile_email_2
   FROM public.provider_accounts pa
 )
 SELECT da.id, da.service_name, da.credential_email, da.total_profiles, da.is_active, da.expiry_date, da.force_available, da.extra_profile_target_service, da.extra_profile_email_1, da.extra_profile_email_2,
   (
     count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
     count(DISTINCT ci.id) FILTER (WHERE ci.status NOT IN ('cancelled', 'expired', 'rejected'))
   ) AS profiles_used,
   CASE
     WHEN da.force_available THEN greatest(
       da.total_profiles - (
         count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
         count(DISTINCT ci.id) FILTER (WHERE ci.status NOT IN ('cancelled', 'expired', 'rejected'))
       ), 1
     )
     ELSE da.total_profiles - (
       count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
       count(DISTINCT ci.id) FILTER (WHERE ci.status NOT IN ('cancelled', 'expired', 'rejected'))
     )
   END AS profiles_available
 FROM decrypted_accounts da
 LEFT JOIN public.subscriptions s ON s.provider_account_id = da.id
 LEFT JOIN public.combo_subscription_items ci ON ci.provider_account_id = da.id
 LEFT JOIN public.subscriptions cs ON cs.id = ci.subscription_id
 WHERE public.has_role(auth.uid(), 'admin')
 GROUP BY da.id, da.service_name, da.credential_email, da.total_profiles, da.is_active, da.expiry_date, da.force_available, da.extra_profile_target_service, da.extra_profile_email_1, da.extra_profile_email_2;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_stock()
 RETURNS TABLE(service_name text, profiles_available bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
 WITH capacity AS (
   SELECT pa.id, trim(lower(pa.service_name)) AS service_key, pa.total_profiles, pa.force_available
   FROM public.provider_accounts pa
   WHERE pa.is_active = true
 ),
 individual_usage AS (
   SELECT c.id, count(s.id) AS used
   FROM capacity c
   LEFT JOIN public.subscriptions s ON s.provider_account_id = c.id AND s.status NOT IN ('cancelled', 'expired', 'rejected')
   GROUP BY c.id
 ),
 combo_usage AS (
   SELECT c.id, count(m.id) AS used
   FROM capacity c
   LEFT JOIN (
     SELECT ci.id, ci.provider_account_id
     FROM public.combo_subscription_items ci
     JOIN public.subscriptions cs ON cs.id = ci.subscription_id
     WHERE ci.status NOT IN ('cancelled', 'expired', 'rejected') AND ci.provider_account_id IS NOT NULL
   ) m ON m.provider_account_id = c.id
   GROUP BY c.id
 ),
 by_name AS (
   SELECT c.service_key, sum(c.total_profiles) AS total_profiles, sum(coalesce(iu.used, 0)) AS individual_used, sum(coalesce(cu.used, 0)) AS combo_used, bool_or(c.force_available) AS force_available
   FROM capacity c
   LEFT JOIN individual_usage iu ON iu.id = c.id
   LEFT JOIN combo_usage cu ON cu.id = c.id
   GROUP BY c.service_key
 ),
 extra_bonus_by_target AS (
   SELECT trim(lower(pa.extra_profile_target_service)) AS service_key, count(*) * 2 AS bonus_capacity,
     sum(
       (CASE WHEN nullif(btrim(pa.extra_profile_email_1), '') IS NOT NULL THEN 1 ELSE 0 END) +
       (CASE WHEN nullif(btrim(pa.extra_profile_email_2), '') IS NOT NULL THEN 1 ELSE 0 END)
     ) AS bonus_used
   FROM public.provider_accounts pa
   WHERE pa.is_active = true AND pa.extra_profile_target_service IS NOT NULL AND btrim(pa.extra_profile_target_service) <> ''
   GROUP BY trim(lower(pa.extra_profile_target_service))
 ),
 pending_individual AS (
   SELECT trim(lower(s.service_name)) AS service_key, count(*) AS pending_count
   FROM public.subscriptions s
   LEFT JOIN public.services sv ON sv.id = s.service_id
   WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
     AND s.credential_email IS NULL
     AND (
       sv.account_type IS NULL OR lower(sv.account_type) LIKE '%perfil%' OR lower(sv.account_type) LIKE '%pantalla%'
     )
   GROUP BY trim(lower(s.service_name))
 ),
 pending_combo AS (
   SELECT trim(lower(ci.service_name)) AS service_key, count(*) AS pending_count
   FROM public.combo_subscription_items ci
   JOIN public.subscriptions cs ON cs.id = ci.subscription_id
   LEFT JOIN public.services sv ON sv.id = ci.service_id
   WHERE ci.status NOT IN ('cancelled', 'expired', 'rejected')
     AND ci.credential_email IS NULL
     AND (
       sv.account_type IS NULL OR lower(sv.account_type) LIKE '%perfil%' OR lower(sv.account_type) LIKE '%pantalla%'
     )
   GROUP BY trim(lower(ci.service_name))
 ),
 pending_by_name AS (
   SELECT service_key, sum(pending_count) AS pending_count
   FROM (
     SELECT * FROM pending_individual
     UNION ALL
     SELECT * FROM pending_combo
   ) p
   GROUP BY service_key
 ),
 all_keys AS (
   SELECT service_key FROM by_name
   UNION
   SELECT service_key FROM extra_bonus_by_target
 )
 SELECT ak.service_key AS service_name,
   CASE
     WHEN coalesce(bn.force_available, false) THEN greatest(
       coalesce(bn.total_profiles, 0) + coalesce(eb.bonus_capacity, 0) - coalesce(bn.individual_used, 0) - coalesce(bn.combo_used, 0) - coalesce(eb.bonus_used, 0) - coalesce(pn.pending_count, 0),
       1
     )
     ELSE coalesce(bn.total_profiles, 0) + coalesce(eb.bonus_capacity, 0) - coalesce(bn.individual_used, 0) - coalesce(bn.combo_used, 0) - coalesce(eb.bonus_used, 0) - coalesce(pn.pending_count, 0)
   END AS profiles_available
 FROM all_keys ak
 LEFT JOIN by_name bn ON bn.service_key = ak.service_key
 LEFT JOIN extra_bonus_by_target eb ON eb.service_key = ak.service_key
 LEFT JOIN pending_by_name pn ON pn.service_key = ak.service_key;
$function$;

CREATE OR REPLACE FUNCTION public.resync_provider_password(p_account_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
  _password text;
  _affected integer;
  _combo_affected integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;

  SELECT credential_password INTO _password FROM provider_accounts WHERE id = p_account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cuenta de proveedor no encontrada'; END IF;

  _password := public._try_decrypt_legacy(_password, _enc_key);
  IF _password IS NULL OR _password = '' THEN RAISE EXCEPTION 'La cuenta no tiene contraseña guardada'; END IF;

  UPDATE subscriptions
  SET credential_password = encode(pgp_sym_encrypt(_password, _enc_key), 'base64'), updated_at = NOW()
  WHERE provider_account_id = p_account_id AND status NOT IN ('cancelled', 'expired', 'rejected');
  GET DIAGNOSTICS _affected = ROW_COUNT;

  -- Un combo no guarda su credencial en subscriptions: cada servicio incluido
  -- tiene la suya propia en combo_subscription_items, así que también hay que
  -- repartirla ahí cuando ese ítem quedó ligado a esta misma cuenta. Se filtra
  -- por el status del ítem, no el del combo padre: si ESE servicio puntual
  -- está cancelado/expirado/en reposición, no debe recibir contraseña nueva
  -- aunque el resto del combo siga activo.
  UPDATE combo_subscription_items ci
  SET credential_password = encode(pgp_sym_encrypt(_password, _enc_key), 'base64')
  FROM subscriptions s
  WHERE ci.subscription_id = s.id
    AND ci.provider_account_id = p_account_id
    AND ci.status NOT IN ('cancelled', 'expired', 'rejected');
  GET DIAGNOSTICS _combo_affected = ROW_COUNT;

  RETURN _affected + _combo_affected;
END;
$function$;
