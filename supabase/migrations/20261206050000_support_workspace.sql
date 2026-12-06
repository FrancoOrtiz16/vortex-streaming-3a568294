BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.support_restock_queue()
RETURNS TABLE(id uuid, title text, since timestamptz)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT s.id, s.service_name, coalesce(s.reposicion_started_at, s.updated_at, s.created_at)
  FROM public.subscriptions s
  WHERE (
    s.status = 'esperando_reposicion'
    OR (s.status IN ('active', 'confirmed', 'procesando_credenciales') AND EXISTS (
      SELECT 1 FROM public.combo_subscription_items ci
      WHERE ci.subscription_id = s.id AND ci.status = 'esperando_reposicion'
    ))
  ) AND private.support_can_access_customer(s.user_id);
$$;
REVOKE ALL ON FUNCTION private.support_restock_queue() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.support_workspace()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_admin_or_support() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  WITH receipts AS MATERIALIZED (
    SELECT ph.id, ph.created_at AS since, ph.subscription_id, ph.gaming_order_id, ph.user_id
    FROM public.payment_history ph
    WHERE ph.status = 'pending_approval' AND ph.merchant_payment_id IS NULL
      AND private.support_can_access_customer(ph.user_id)
  ), orders AS MATERIALIZED (
    SELECT o.id, o.product_name AS title, o.created_at AS since
    FROM public.orders o
    WHERE o.status IN ('pending', 'pending_approval', 'processing_credentials')
      AND private.support_can_access_customer(o.user_id)
  ), restock AS MATERIALIZED (
    SELECT * FROM private.support_restock_queue()
  ), gaming AS MATERIALIZED (
    SELECT g.id, g.product_name AS title, coalesce(g.updated_at, g.created_at) AS since
    FROM public.gaming_topup_orders g
    WHERE g.status = 'processing' AND private.support_can_access_customer(g.user_id)
  ), credentials AS (
    SELECT s.id, s.service_name AS title, coalesce(s.updated_at, s.created_at) AS since
    FROM public.subscriptions s
    WHERE s.status = 'procesando_credenciales'
      AND private.support_can_access_customer(s.user_id)
      AND NOT EXISTS (SELECT 1 FROM restock r WHERE r.id = s.id)
    ORDER BY since, s.id LIMIT 12
  ), priority AS (
    (SELECT 'receipts' AS kind, r.id, coalesce(s.service_name, g.product_name, 'Comprobante') AS title, r.since
    FROM (SELECT * FROM receipts ORDER BY since, id LIMIT 12) r
    LEFT JOIN public.subscriptions s ON s.id = r.subscription_id AND s.user_id = r.user_id
    LEFT JOIN public.gaming_topup_orders g ON g.id = r.gaming_order_id AND g.user_id = r.user_id)
    UNION ALL (SELECT 'orders', id, title, since FROM orders ORDER BY since, id LIMIT 12)
    UNION ALL (SELECT 'restock', id, title, since FROM restock ORDER BY since, id LIMIT 12)
    UNION ALL (SELECT 'gaming', id, title, since FROM gaming ORDER BY since, id LIMIT 12)
    UNION ALL SELECT 'credentials', id, title, since FROM credentials
  )
  SELECT jsonb_build_object(
    'receipts', (SELECT count(*) FROM receipts),
    'orders', (SELECT count(*) FROM orders),
    'restock', (SELECT count(*) FROM restock),
    'gaming', (SELECT count(*) FROM gaming),
    'priority', coalesce((
      SELECT jsonb_agg(to_jsonb(p) ORDER BY p.since, p.kind, p.id)
      FROM (SELECT * FROM priority ORDER BY since, kind, id LIMIT 12) p
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.support_subscription_queue(
  p_search text DEFAULT '', p_status text DEFAULT '', p_offset integer DEFAULT 0,
  p_customer uuid DEFAULT NULL, p_id uuid DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  search text := lower(left(btrim(coalesce(p_search, '')), 120));
  result jsonb;
BEGIN
  IF NOT public.is_admin_or_support() THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  WITH matching AS MATERIALIZED (
    SELECT s.id, s.user_id, s.service_name, s.subscription_code, s.next_renewal, s.created_at,
      p.display_name AS customer_name, p.email AS customer_email,
      CASE
        WHEN s.status = 'esperando_reposicion' OR (
          s.status IN ('active', 'confirmed', 'procesando_credenciales') AND EXISTS (
            SELECT 1 FROM public.combo_subscription_items ci
            WHERE ci.subscription_id = s.id AND ci.status = 'esperando_reposicion'
          )
        ) THEN 'esperando_reposicion'
        WHEN s.status IN ('active', 'confirmed') THEN 'active'
        ELSE s.status
      END AS status
    FROM public.subscriptions s
    LEFT JOIN public.profiles p ON p.user_id = s.user_id
    WHERE (p_customer IS NULL OR s.user_id = p_customer) AND (p_id IS NULL OR s.id = p_id)
      AND private.support_can_access_customer(s.user_id)
      AND (search = '' OR position(search IN lower(coalesce(p.display_name, ''))) > 0
        OR position(search IN lower(coalesce(p.email, ''))) > 0
        OR position(search IN lower(s.service_name)) > 0
        OR position(search IN lower(coalesce(s.subscription_code, ''))) > 0)
  )
  SELECT jsonb_build_object(
    'counts', (SELECT jsonb_build_object(
      'all', count(*),
      'pending_approval', count(*) FILTER (WHERE status = 'pending_approval'),
      'procesando_credenciales', count(*) FILTER (WHERE status = 'procesando_credenciales'),
      'esperando_reposicion', count(*) FILTER (WHERE status = 'esperando_reposicion'),
      'active', count(*) FILTER (WHERE status = 'active'),
      'expired', count(*) FILTER (WHERE status = 'expired')
    ) FROM matching),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC, r.id) FROM (
      SELECT * FROM matching
      WHERE coalesce(p_status, '') = '' OR status = p_status
      ORDER BY created_at DESC, id LIMIT 40 OFFSET greatest(coalesce(p_offset, 0), 0)
    ) r), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.support_workspace(), public.support_subscription_queue(text, text, integer, uuid, uuid)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_workspace(), public.support_subscription_queue(text, text, integer, uuid, uuid)
TO authenticated;

-- Broadcast only a change signal. Clients fetch the authorized projections above.
DO $$
DECLARE target text;
BEGIN
  IF to_regprocedure('realtime.send(jsonb,text,text,boolean)') IS NULL OR to_regclass('realtime.messages') IS NULL THEN
    RETURN;
  END IF;

  FOR attempt IN 1..8 LOOP
    BEGIN
      LOCK TABLE ONLY realtime.messages IN ACCESS EXCLUSIVE MODE NOWAIT;
      LOCK TABLE public.combo_subscription_items, public.gaming_topup_orders, public.orders,
        public.payment_history, public.profiles, public.subscriptions IN SHARE ROW EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF attempt = 8 THEN RAISE; END IF;
    END;
    PERFORM pg_sleep(0.25);
  END LOOP;

  CREATE OR REPLACE FUNCTION private.notify_support_workspace()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $body$
  BEGIN
    PERFORM realtime.send('{}'::jsonb, 'changed', 'support-operations', true);
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Support workspace broadcast unavailable (%).', SQLSTATE;
    RETURN NULL;
  END;
  $body$;
  REVOKE ALL ON FUNCTION private.notify_support_workspace() FROM PUBLIC, anon, authenticated;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'realtime'
    AND tablename = 'messages' AND policyname = 'support_workspace_broadcast') THEN
    CREATE POLICY support_workspace_broadcast ON realtime.messages FOR SELECT TO authenticated
    USING (extension = 'broadcast' AND (SELECT realtime.topic()) = 'support-operations'
      AND (SELECT public.is_admin_or_support()));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'realtime'
    AND tablename = 'messages' AND policyname = 'support_workspace_broadcast_scope') THEN
    CREATE POLICY support_workspace_broadcast_scope ON realtime.messages AS RESTRICTIVE FOR SELECT TO authenticated
    USING ((topic IS DISTINCT FROM 'support-operations'
      AND (SELECT realtime.topic()) IS DISTINCT FROM 'support-operations')
      OR (SELECT public.is_admin_or_support()));
  END IF;

  FOREACH target IN ARRAY ARRAY['combo_subscription_items', 'gaming_topup_orders', 'orders', 'payment_history', 'subscriptions'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER support_workspace_changed AFTER INSERT OR UPDATE OF status OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION private.notify_support_workspace()', target);
  END LOOP;
  CREATE OR REPLACE TRIGGER support_workspace_changed
    AFTER UPDATE OF display_name, email ON public.profiles FOR EACH STATEMENT EXECUTE FUNCTION private.notify_support_workspace();
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
