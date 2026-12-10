BEGIN;
SET LOCAL lock_timeout = '4s';

CREATE OR REPLACE FUNCTION public.support_subscription_dashboard(
  p_search text DEFAULT '', p_filter text DEFAULT 'all', p_sort text DEFAULT 'soon',
  p_renewals boolean DEFAULT false, p_offset integer DEFAULT 0,
  p_customer uuid DEFAULT NULL, p_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  search text := lower(left(btrim(coalesce(p_search, '')), 120));
  today date := (now() AT TIME ZONE 'America/Caracas')::date;
  result jsonb;
BEGIN
  IF NOT public.support_has_section('subscriptions') THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF p_filter NOT IN ('all', 'pending', 'dueSoon', 'expired', 'cancelled', 'waitingReplacement', 'credentials')
    OR p_sort NOT IN ('soon', 'name', 'count') THEN
    RAISE EXCEPTION 'Filtro de suscripciones inválido' USING ERRCODE = '22023';
  END IF;

  WITH scoped AS MATERIALIZED (
    SELECT s.id, s.user_id, s.service_id, s.service_name, s.subscription_code, s.created_at,
      s.next_renewal, s.last_renewal, s.renewal_requested_at, s.duration_days, s.client_phone, s.profile_name,
      s.requested_email, s.is_trial,
      nullif(s.credential_password, '') IS NOT NULL AS has_credential_password,
      p.email AS profile_email, p.display_name AS profile_display_name, reseller.user_id IS NOT NULL AS owner_is_reseller,
      coalesce(p.phone, p.profile_phone) AS phone, coalesce(p.display_name, p.email, 'Cliente') AS client_label,
      a.total > 0 AS is_combo, a.total AS combo_access_count,
      CASE WHEN s.status = 'esperando_reposicion' OR
        (s.status IN ('active', 'confirmed', 'procesando_credenciales') AND a.restock) THEN 'esperando_reposicion'
        ELSE s.status END AS status
    FROM public.subscriptions s
    LEFT JOIN public.profiles p ON p.user_id = s.user_id
    LEFT JOIN public.user_roles reseller ON reseller.user_id = s.user_id AND reseller.role = 'reseller'
    CROSS JOIN LATERAL (
      SELECT count(*) AS total, coalesce(bool_or(ci.status = 'esperando_reposicion'), false) AS restock
      FROM public.combo_subscription_items ci WHERE ci.subscription_id = s.id
    ) a
    WHERE (p_customer IS NULL OR s.user_id = p_customer) AND (p_id IS NULL OR s.id = p_id)
      AND private.support_can_access_customer(s.user_id)
      AND (search = '' OR position(search IN lower(coalesce(p.display_name, ''))) > 0
        OR position(search IN lower(coalesce(p.email, ''))) > 0
        OR position(search IN lower(s.service_name)) > 0
        OR position(search IN lower(coalesce(s.subscription_code, ''))) > 0
        OR position(search IN lower(coalesce(s.profile_name, ''))) > 0
        OR position(search IN s.id::text) > 0
        OR (position('@' IN search) > 0 AND (
          position(search IN lower(coalesce(public._try_decrypt_legacy(s.credential_email, private.enc_key()), ''))) > 0
          OR EXISTS (SELECT 1 FROM public.combo_subscription_items ci WHERE ci.subscription_id = s.id
            AND position(search IN lower(coalesce(public._try_decrypt_legacy(ci.credential_email, private.enc_key()), ''))) > 0)
        )))
  ), categorized AS MATERIALIZED (
    SELECT s.*,
      s.status IN ('active', 'confirmed') AS active,
      s.status IN ('pending_approval', 'procesando_credenciales') AS pending,
      s.status IN ('active', 'confirmed') AND (s.next_renewal AT TIME ZONE 'UTC')::date <= today + 7 AS due_soon
    FROM scoped s
  ), filtered AS MATERIALIZED (
    SELECT * FROM categorized s WHERE CASE p_filter
      WHEN 'all' THEN true
      WHEN 'pending' THEN s.pending AND (NOT p_renewals OR s.renewal_requested_at IS NOT NULL)
      WHEN 'credentials' THEN s.status = 'procesando_credenciales'
      WHEN 'dueSoon' THEN s.due_soon
      WHEN 'expired' THEN s.status = 'expired'
      WHEN 'cancelled' THEN s.status = 'cancelled'
      WHEN 'waitingReplacement' THEN s.status = 'esperando_reposicion'
      ELSE false END
  ), groups AS (
    SELECT s.user_id, min(lower(s.client_label)) AS label, count(*) AS size, bool_or(s.pending) AS urgent,
      min(s.next_renewal) FILTER (WHERE s.active) AS next_date
    FROM filtered s GROUP BY s.user_id
  ), page AS MATERIALIZED (
    SELECT g.user_id, row_number() OVER (ORDER BY
      CASE WHEN p_sort = 'count' THEN g.size END DESC NULLS LAST,
      CASE WHEN p_sort = 'soon' THEN g.urgent END DESC NULLS LAST,
      CASE WHEN p_sort = 'soon' THEN g.next_date END NULLS LAST, g.label, g.user_id) AS sequence
    FROM groups g ORDER BY sequence LIMIT 41 OFFSET greatest(coalesce(p_offset, 0), 0)
  )
  SELECT jsonb_build_object(
    'counts', (SELECT jsonb_build_object(
      'all', count(*), 'active', count(*) FILTER (WHERE active), 'pending', count(*) FILTER (WHERE pending),
      'dueSoon', count(*) FILTER (WHERE due_soon), 'expired', count(*) FILTER (WHERE status = 'expired'),
      'cancelled', count(*) FILTER (WHERE status = 'cancelled'),
      'waitingReplacement', count(*) FILTER (WHERE status = 'esperando_reposicion'), 'unique', count(DISTINCT service_name)
    ) FROM categorized),
    'has_more', (SELECT count(*) > 40 FROM page),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(s) - ARRAY['active','pending','due_soon'] ORDER BY p.sequence, s.id)
      FROM filtered s JOIN (SELECT * FROM page ORDER BY sequence LIMIT 40) p USING (user_id)), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.support_subscription_reminder(p_subscription_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  sub public.subscriptions%ROWTYPE;
  customer public.profiles%ROWTYPE;
  accesses jsonb;
  templates jsonb;
  has_combo boolean;
  in_restock boolean;
  customer_profile text;
BEGIN
  IF NOT public.support_has_section('subscriptions') THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  SELECT * INTO sub FROM public.subscriptions s WHERE s.id = p_subscription_id;
  IF NOT FOUND OR NOT private.support_can_access_customer(sub.user_id) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  IF sub.status NOT IN ('active', 'confirmed', 'esperando_reposicion', 'expired') THEN
    RAISE EXCEPTION 'Esta suscripción no admite recordatorios' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO customer FROM public.profiles p WHERE p.user_id = sub.user_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('service_name', ci.service_name,
      'credential_email', coalesce(public._try_decrypt_legacy(ci.credential_email, private.enc_key()), ''))
      ORDER BY ci.sort_order, ci.id), '[]'::jsonb),
      coalesce(bool_or(ci.status = 'esperando_reposicion'), false),
      (array_agg(btrim(ci.profile_name) ORDER BY ci.sort_order, ci.id) FILTER (WHERE nullif(btrim(ci.profile_name), '') IS NOT NULL))[1]
  INTO accesses, in_restock, customer_profile
  FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id;
  has_combo := jsonb_array_length(accesses) > 0;
  IF NOT has_combo THEN
    accesses := jsonb_build_array(jsonb_build_object('service_name', sub.service_name,
      'credential_email', coalesce(public._try_decrypt_legacy(sub.credential_email, private.enc_key()), '')));
  END IF;
  SELECT coalesce(jsonb_object_agg(replace(a.key, 'admin_message_', ''), a.value), '{}'::jsonb) INTO templates
  FROM (SELECT DISTINCT ON (setting.key) setting.key, setting.value FROM public.app_settings setting
    WHERE setting.key IN ('admin_message_renewal_reminder', 'admin_message_expired') ORDER BY setting.key, setting.updated_at DESC NULLS LAST) a;
  RETURN jsonb_build_object('is_reseller', coalesce(public.has_role(sub.user_id, 'reseller'::public.app_role), false),
    'is_combo', has_combo, 'owner_name', customer.display_name, 'owner_email', customer.email,
    'owner_phone', coalesce(customer.phone, customer.profile_phone), 'client_phone', sub.client_phone,
    'profile_name', coalesce(nullif(btrim(sub.profile_name), ''), customer_profile),
    'next_renewal', sub.next_renewal, 'status', CASE WHEN in_restock AND sub.status <> 'expired' THEN 'esperando_reposicion' ELSE sub.status END,
    'service_name', sub.service_name, 'access', accesses, 'templates', templates);
END;
$$;

CREATE OR REPLACE FUNCTION public.support_reveal_subscription_access(p_subscription_id uuid, p_item_id uuid DEFAULT NULL)
RETURNS TABLE(access_password text, access_pin text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  sub public.subscriptions%ROWTYPE;
  item public.combo_subscription_items%ROWTYPE;
BEGIN
  IF NOT public.support_has_section('subscriptions') THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  SELECT * INTO sub FROM public.subscriptions s WHERE s.id = p_subscription_id;
  IF NOT FOUND OR NOT private.support_can_access_customer(sub.user_id) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  IF p_item_id IS NOT NULL THEN
    SELECT * INTO item FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id AND ci.id = p_item_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  ELSIF EXISTS (SELECT 1 FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id) THEN
    RAISE EXCEPTION 'Selecciona el servicio del combo' USING ERRCODE = '22023';
  END IF;
  IF public.is_support_only() THEN
    INSERT INTO public.support_operation_audit(operator_id, table_name, record_id, previous_status, new_status, action)
    VALUES (auth.uid(), CASE WHEN p_item_id IS NULL THEN 'subscriptions' ELSE 'combo_subscription_items' END,
      coalesce(p_item_id, sub.id), coalesce(item.status, sub.status), coalesce(item.status, sub.status), 'credentials_viewed');
  END IF;
  RETURN QUERY SELECT public._try_decrypt_legacy(CASE WHEN p_item_id IS NULL THEN sub.credential_password ELSE item.credential_password END, private.enc_key()),
    public._try_decrypt_legacy(CASE WHEN p_item_id IS NULL THEN sub.profile_pin ELSE item.profile_pin END, private.enc_key());
END;
$$;

REVOKE ALL ON FUNCTION public.support_subscription_dashboard(text,text,text,boolean,integer,uuid,uuid),
  public.support_subscription_reminder(uuid), public.support_reveal_subscription_access(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_subscription_dashboard(text,text,text,boolean,integer,uuid,uuid),
  public.support_subscription_reminder(uuid), public.support_reveal_subscription_access(uuid,uuid) TO authenticated;

-- The dashboard uses projections and on-demand RPCs for private access data.
DO $$
BEGIN
  FOR attempt IN 1..8 LOOP
    BEGIN
      LOCK TABLE public.combo_subscription_items, public.subscriptions IN ACCESS EXCLUSIVE MODE NOWAIT;
      RETURN;
    EXCEPTION WHEN lock_not_available THEN
      IF attempt = 8 THEN
        RAISE EXCEPTION 'Hay actividad concurrente en las suscripciones' USING ERRCODE = '55P03';
      END IF;
    END;
    PERFORM pg_sleep(0.25);
  END LOOP;
END;
$$;
DROP POLICY IF EXISTS support_subscription_projection_only ON public.subscriptions;
CREATE POLICY support_subscription_projection_only ON public.subscriptions AS RESTRICTIVE FOR SELECT TO authenticated
USING (NOT public.is_support_only());
DROP POLICY IF EXISTS support_subscription_projection_only ON public.combo_subscription_items;
CREATE POLICY support_subscription_projection_only ON public.combo_subscription_items AS RESTRICTIVE FOR SELECT TO authenticated
USING (NOT public.is_support_only());

NOTIFY pgrst, 'reload schema';
COMMIT;
