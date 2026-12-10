BEGIN;
SET LOCAL lock_timeout = '4s';

CREATE TABLE IF NOT EXISTS private.support_access (
  user_id uuid PRIMARY KEY,
  id uuid GENERATED ALWAYS AS (user_id) STORED,
  sections text[] NOT NULL,
  commission_percent numeric(5,2) CHECK (commission_percent BETWEEN 0 AND 100),
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.support_access FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS archive_deleted_support_access ON private.support_access;
CREATE TRIGGER archive_deleted_support_access AFTER DELETE ON private.support_access
FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();

CREATE OR REPLACE FUNCTION private.support_default_sections()
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT ARRAY['overview','orders','receipts','gaming-orders','subscriptions','customers'];
$$;

CREATE OR REPLACE FUNCTION public.support_my_sections()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN public.is_support_only() AND public.is_admin_or_support() THEN
    coalesce((SELECT a.sections FROM private.support_access a WHERE a.user_id = auth.uid()), private.support_default_sections())
    ELSE ARRAY[]::text[] END;
$$;

CREATE OR REPLACE FUNCTION public.support_has_section(p_section text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN public.is_support_only() THEN coalesce(p_section = ANY(public.support_my_sections()), false)
    ELSE public.is_admin_or_support() END;
$$;

CREATE OR REPLACE FUNCTION public.admin_support_members()
RETURNS TABLE(user_id uuid, name text, email text, sections text[], commission_percent numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT p.user_id, coalesce(p.display_name, p.email, p.user_id::text), p.email,
    coalesce(a.sections, private.support_default_sections()), a.commission_percent
  FROM public.profiles p JOIN public.user_roles role ON role.user_id = p.user_id AND role.role = 'support'
  LEFT JOIN private.support_access a ON a.user_id = p.user_id
  WHERE p.owner_id IS NOT DISTINCT FROM public.current_tenant_owner()
    AND NOT coalesce(public.has_role(p.user_id, 'admin'::public.app_role), false)
  ORDER BY 2, p.user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_save_support_access(p_user_id uuid, p_sections text[], p_commission_percent numeric DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE allowed constant text[] := ARRAY['overview', 'orders', 'receipts', 'gaming-orders', 'subscriptions', 'customers', 'users', 'purchase-references', 'sales', 'reseller-ranking', 'abandoned-carts', 'activity', 'inventory', 'categories', 'stock', 'combo-stock', 'providers', 'provider-costs', 'reseller-pricing', 'gaming-inventory', 'gaming-provider-costs', 'gaming-reseller-pricing', 'bundle-promotions', 'promo-codes', 'reviews', 'payments', 'settings', 'deleted-records'];
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.user_roles r JOIN public.profiles p ON p.user_id = r.user_id
  WHERE r.user_id = p_user_id AND r.role = 'support' AND p.owner_id IS NOT DISTINCT FROM public.current_tenant_owner()
    AND NOT coalesce(public.has_role(p.user_id, 'admin'::public.app_role), false)
  FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuario de Soporte no disponible'; END IF;
  IF p_sections IS NULL OR cardinality(p_sections) > cardinality(allowed) OR NOT p_sections <@ allowed THEN
    RAISE EXCEPTION 'Sección inválida';
  END IF;
  IF p_commission_percent IS NOT NULL AND
    (p_commission_percent NOT BETWEEN 0 AND 100 OR p_commission_percent <> round(p_commission_percent, 2)) THEN
    RAISE EXCEPTION 'La comisión debe estar entre 0 y 100 con hasta dos decimales';
  END IF;
  INSERT INTO private.support_access(user_id, sections, commission_percent, updated_by)
  VALUES (p_user_id, ARRAY(SELECT DISTINCT unnest(p_sections) ORDER BY 1), p_commission_percent, auth.uid())
  ON CONFLICT (user_id) DO UPDATE SET sections = excluded.sections,
    commission_percent = excluded.commission_percent, updated_by = excluded.updated_by, updated_at = now();
END;
$$;

DO $$
BEGIN
  FOR attempt IN 1..8 LOOP
    BEGIN
      LOCK TABLE public.combo_subscription_items, public.gaming_provider_costs, public.gaming_topup_orders, public.orders, public.payment_history,
        public.subscriptions, public.support_operation_audit, storage.objects IN ACCESS EXCLUSIVE MODE NOWAIT;
      RETURN;
    EXCEPTION WHEN lock_not_available THEN
      IF attempt = 8 THEN
        RAISE EXCEPTION 'Hay actividad concurrente en las tablas de Soporte' USING ERRCODE = '55P03';
      END IF;
    END;
    PERFORM pg_sleep(0.25);
  END LOOP;
END;
$$;
ALTER TABLE public.support_operation_audit ADD COLUMN IF NOT EXISTS commission_percent numeric(5,2),
  ADD COLUMN IF NOT EXISTS gaming_margin_usd numeric;

CREATE OR REPLACE FUNCTION private.support_gaming_margin(p_order uuid, p_amount numeric, p_notes text)
RETURNS numeric LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT private.streaming_payment_usd(p_amount, p_notes) - sum(c.cost_per_unit)
  FROM public.gaming_provider_costs c WHERE c.linked_order_id = p_order AND c.cost_per_unit > 0;
$$;
REVOKE ALL ON FUNCTION private.support_gaming_margin(uuid,numeric,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.settle_support_gaming_margin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Serialize with receipt approval so a concurrent cost cannot be missed.
  PERFORM 1 FROM public.gaming_topup_orders g WHERE g.id = NEW.linked_order_id FOR SHARE;
  UPDATE public.support_operation_audit a
  SET gaming_margin_usd = private.support_gaming_margin(ph.gaming_order_id, ph.amount, ph.notes)
  FROM public.payment_history ph
  WHERE ph.gaming_order_id = NEW.linked_order_id AND ph.status = 'approved'
    AND a.table_name = 'payment_history' AND a.record_id = ph.id AND a.new_status = 'approved' AND a.gaming_margin_usd IS NULL;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.settle_support_gaming_margin() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS settle_support_gaming_margin ON public.gaming_provider_costs;
CREATE TRIGGER settle_support_gaming_margin AFTER INSERT OR UPDATE OF cost_per_unit, linked_order_id ON public.gaming_provider_costs
FOR EACH ROW WHEN (NEW.linked_order_id IS NOT NULL AND NEW.cost_per_unit > 0) EXECUTE FUNCTION private.settle_support_gaming_margin();

CREATE OR REPLACE FUNCTION private.audit_support_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.is_support_only() THEN
    INSERT INTO public.support_operation_audit
      (operator_id, table_name, record_id, previous_status, new_status, action, commission_percent, gaming_margin_usd)
    VALUES (auth.uid(), TG_TABLE_NAME, NEW.id, OLD.status, NEW.status, TG_ARGV[0],
      CASE WHEN TG_TABLE_NAME = 'payment_history' AND NEW.status = 'approved' AND OLD.status <> 'approved' THEN
        (SELECT a.commission_percent FROM private.support_access a WHERE a.user_id = auth.uid()) END,
      CASE WHEN TG_TABLE_NAME = 'payment_history' AND NEW.status = 'approved' THEN
        private.support_gaming_margin((to_jsonb(NEW)->>'gaming_order_id')::uuid,
          (to_jsonb(NEW)->>'amount')::numeric, to_jsonb(NEW)->>'notes') END);
  END IF;
  RETURN NEW;
END;
$$;

-- Keep authorization local to each resource, including direct PostgREST requests.
DO $$
DECLARE rule record;
BEGIN
  FOR rule IN SELECT * FROM (VALUES
    ('orders', 'public.support_has_section(''orders'')'),
    ('payment_history', 'public.support_has_section(''receipts'')'),
    ('subscriptions', 'public.support_has_section(''subscriptions'')'),
    ('combo_subscription_items', 'public.support_has_section(''subscriptions'')'),
    ('gaming_topup_orders', 'public.support_has_section(''gaming-orders'')')
  ) AS s(relation, predicate) ORDER BY relation LOOP
    EXECUTE format('DROP POLICY IF EXISTS support_section_access ON public.%I', rule.relation);
    EXECUTE format('CREATE POLICY support_section_access ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT public.is_support_only() OR (%s)) WITH CHECK (NOT public.is_support_only() OR (%s))',
      rule.relation, rule.predicate, rule.predicate);
  END LOOP;
END;
$$;

-- A receipt upload is stored under the customer's UUID. An operator needs the
-- receipt grant and the existing customer scope before signing an object.
CREATE OR REPLACE FUNCTION private.support_can_read_receipt(p_path text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN split_part(p_path, '/', 1) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    THEN public.support_has_section('receipts') AND private.support_can_access_customer(split_part(p_path, '/', 1)::uuid)
    ELSE false END;
$$;
REVOKE ALL ON FUNCTION private.support_can_read_receipt(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.support_can_read_receipt(text) TO authenticated;
DROP POLICY IF EXISTS support_receipts_scope ON storage.objects;
CREATE POLICY support_receipts_scope ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
USING (bucket_id <> 'receipts' OR NOT public.is_support_only() OR private.support_can_read_receipt(name));
DROP POLICY IF EXISTS support_receipts_update ON storage.objects;
DROP POLICY IF EXISTS support_receipts_update_scope ON storage.objects;
CREATE POLICY support_receipts_update_scope ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
USING (NOT public.is_support_only()) WITH CHECK (NOT public.is_support_only());

CREATE OR REPLACE FUNCTION public.support_customers(p_search text DEFAULT '', p_offset integer DEFAULT 0)
RETURNS TABLE(user_id uuid, display_name text, email text, phone text, is_active boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.support_has_section('customers') THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT p.user_id, p.display_name, p.email, coalesce(p.phone, p.profile_phone), p.is_active
  FROM public.profiles p
  WHERE private.support_can_access_customer(p.user_id)
    AND (
      btrim(coalesce(p_search, '')) = '' OR position(lower(btrim(p_search)) IN lower(coalesce(p.display_name, ''))) > 0
      OR position(lower(btrim(p_search)) IN lower(coalesce(p.email, ''))) > 0
      OR position(btrim(p_search) IN coalesce(p.phone, p.profile_phone, '')) > 0
    )
  ORDER BY p.display_name NULLS LAST, p.user_id LIMIT 40 OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.support_update_customer_contact(p_user_id uuid, p_display_name text, p_phone text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  display text := nullif(btrim(p_display_name), '');
  phone_number text := nullif(btrim(p_phone), '');
BEGIN
  IF NOT public.support_has_section('customers') THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  IF NOT private.support_can_access_customer(p_user_id) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  IF length(display) > 120 OR (phone_number IS NOT NULL AND phone_number !~ '^\+[0-9]{7,15}$') THEN
    RAISE EXCEPTION 'Indica un teléfono con código internacional y un nombre de hasta 120 caracteres' USING ERRCODE = '22023';
  END IF;
  UPDATE public.profiles SET display_name = display, phone = phone_number, profile_phone = phone_number
  WHERE user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.support_subscription_access(p_subscription_id uuid)
RETURNS TABLE(item_id uuid, service_name text, status text, access_email text,
  has_password boolean, profile_name text, has_pin boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE sub public.subscriptions%ROWTYPE;
BEGIN
  IF NOT public.support_has_section('subscriptions') THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  SELECT * INTO sub FROM public.subscriptions s WHERE s.id = p_subscription_id;
  IF NOT FOUND OR NOT private.support_can_access_customer(sub.user_id) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  -- The operator can replace the access. Existing passwords and PINs never
  -- leave this endpoint.
  RETURN QUERY SELECT ci.id, ci.service_name, ci.status,
    public._try_decrypt_legacy(ci.credential_email, private.enc_key()),
    nullif(ci.credential_password, '') IS NOT NULL, ci.profile_name, nullif(ci.profile_pin, '') IS NOT NULL
  FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id ORDER BY ci.sort_order, ci.id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, sub.service_name, sub.status,
      public._try_decrypt_legacy(sub.credential_email, private.enc_key()),
      nullif(sub.credential_password, '') IS NOT NULL, sub.profile_name, nullif(sub.profile_pin, '') IS NOT NULL;
  END IF;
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
  IF NOT public.support_has_section('subscriptions') THEN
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

CREATE OR REPLACE FUNCTION public.support_workspace()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT (public.support_has_section('overview') OR public.support_has_section('receipts')
    OR public.support_has_section('orders') OR public.support_has_section('subscriptions') OR public.support_has_section('gaming-orders')) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  WITH receipts AS MATERIALIZED (
    SELECT ph.id, ph.created_at AS since, ph.subscription_id, ph.gaming_order_id, ph.user_id
    FROM public.payment_history ph
    WHERE public.support_has_section('receipts') AND ph.status = 'pending_approval' AND ph.merchant_payment_id IS NULL
      AND private.support_can_access_customer(ph.user_id)
  ), orders AS MATERIALIZED (
    SELECT o.id, o.product_name AS title, o.created_at AS since
    FROM public.orders o
    WHERE public.support_has_section('orders') AND o.status IN ('pending', 'pending_approval', 'processing_credentials')
      AND private.support_can_access_customer(o.user_id)
  ), restock AS MATERIALIZED (
    SELECT * FROM private.support_restock_queue() WHERE public.support_has_section('subscriptions')
  ), gaming AS MATERIALIZED (
    SELECT g.id, g.product_name AS title, coalesce(g.updated_at, g.created_at) AS since
    FROM public.gaming_topup_orders g
    WHERE public.support_has_section('gaming-orders') AND g.status = 'processing' AND private.support_can_access_customer(g.user_id)
  ), credentials AS (
    SELECT s.id, s.service_name AS title, coalesce(s.updated_at, s.created_at) AS since
    FROM public.subscriptions s
    WHERE public.support_has_section('subscriptions') AND s.status = 'procesando_credenciales'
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

CREATE OR REPLACE FUNCTION public.support_operate(p_action text, p_id uuid, p_detail jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  payment public.payment_history%ROWTYPE;
  sub public.subscriptions%ROWTYPE;
  component public.combo_subscription_items%ROWTYPE;
  gaming public.gaming_topup_orders%ROWTYPE;
  pending_order public.orders%ROWTYPE;
  item_id uuid;
  days integer;
  receipt text;
  access_email text;
  access_password text;
  access_profile text;
  access_pin text;
  delivery_data text;
  resume_days integer;
BEGIN
  IF NOT public.support_has_section(CASE p_action
    WHEN 'approve_receipt' THEN 'receipts' WHEN 'reject_receipt' THEN 'receipts'
    WHEN 'complete_order' THEN 'orders' WHEN 'deliver_gaming' THEN 'gaming-orders'
    WHEN 'waiting_restock' THEN 'subscriptions' WHEN 'deliver_subscription' THEN 'subscriptions'
  END) THEN RAISE EXCEPTION 'Acceso restringido' USING ERRCODE = '42501'; END IF;

  IF p_action IN ('approve_receipt','reject_receipt') THEN
    SELECT * INTO payment FROM public.payment_history ph WHERE ph.id = p_id FOR UPDATE;
    IF NOT FOUND OR NOT private.support_can_access_customer(payment.user_id) THEN
      RAISE EXCEPTION 'Comprobante no disponible' USING ERRCODE = '42501';
    END IF;
    IF (payment.status = 'approved' AND p_action = 'approve_receipt') OR
      (payment.status = 'rejected' AND p_action = 'reject_receipt') THEN RETURN; END IF;
    IF payment.status <> 'pending_approval' OR payment.merchant_payment_id IS NOT NULL OR payment.amount <= 0 THEN
      RAISE EXCEPTION 'El pago no admite aprobación manual';
    END IF;

    IF payment.gaming_order_id IS NOT NULL AND payment.subscription_id IS NULL THEN
      SELECT * INTO gaming FROM public.gaming_topup_orders g
      WHERE g.id = payment.gaming_order_id AND g.user_id = payment.user_id FOR UPDATE;
      IF NOT FOUND OR gaming.status <> 'pending_approval' THEN RAISE EXCEPTION 'La recarga ya fue procesada'; END IF;
      receipt := coalesce(nullif(payment.receipt_url, ''), nullif(gaming.receipt_url, ''));
    ELSIF payment.subscription_id IS NOT NULL AND payment.gaming_order_id IS NULL THEN
      SELECT * INTO sub FROM public.subscriptions s
      WHERE s.id = payment.subscription_id AND s.user_id = payment.user_id FOR UPDATE;
      IF NOT FOUND OR sub.status <> 'pending_approval' THEN RAISE EXCEPTION 'La suscripción ya fue procesada'; END IF;
      IF NOT coalesce(payment.is_renewal, false) AND EXISTS (
        SELECT 1 FROM public.payment_history ph WHERE ph.subscription_id = sub.id AND ph.status = 'approved'
      ) THEN RAISE EXCEPTION 'Ya existe un pago aprobado para esta compra'; END IF;
      receipt := coalesce(nullif(payment.receipt_url, ''), nullif(sub.receipt_url, ''));
      IF coalesce(payment.is_renewal, false) THEN
        IF sub.renewal_requested_at IS NULL THEN RAISE EXCEPTION 'La renovación ya fue procesada'; END IF;
        days := payment.renewal_days;
        IF days IS NULL THEN
          SELECT public.plan_type_days(s.plan_type, s.duration_days) INTO days FROM public.services s
          WHERE s.id = coalesce(payment.renewal_service_id, sub.service_id);
        END IF;
        IF p_action = 'approve_receipt' AND coalesce(days, sub.duration_days, 0) <= 0 THEN RAISE EXCEPTION 'No se encontró la duración de renovación'; END IF;
      END IF;
    ELSE
      RAISE EXCEPTION 'Vincula el comprobante a una suscripción o recarga';
    END IF;

    IF receipt IS NULL THEN RAISE EXCEPTION 'El pago no tiene comprobante adjunto'; END IF;
    IF p_action = 'reject_receipt' THEN
      UPDATE public.payment_history SET status = 'rejected' WHERE id = p_id;
      IF payment.gaming_order_id IS NOT NULL THEN
        UPDATE public.gaming_topup_orders SET status = 'rejected' WHERE id = gaming.id;
      ELSIF coalesce(payment.is_renewal, false) THEN
        UPDATE public.subscriptions SET status = CASE WHEN sub.next_renewal > now() THEN 'active' ELSE 'expired' END,
          renewal_requested_at = NULL WHERE id = sub.id;
      ELSE
        UPDATE public.subscriptions SET status = 'rejected' WHERE id = sub.id;
      END IF;
      RETURN;
    END IF;
    UPDATE public.payment_history SET status = 'approved' WHERE id = p_id;
    IF payment.gaming_order_id IS NOT NULL THEN
      UPDATE public.gaming_topup_orders SET status = 'processing' WHERE id = gaming.id;
    ELSIF coalesce(payment.is_renewal, false) THEN
      UPDATE public.subscriptions SET status = 'active', last_renewal = now(), renewal_requested_at = NULL,
        next_renewal = greatest(now(), sub.next_renewal) + make_interval(days => coalesce(days, sub.duration_days))
      WHERE id = sub.id;
      UPDATE public.combo_subscription_items SET status = 'active' WHERE subscription_id = sub.id AND status = 'expired';
    ELSE
      UPDATE public.subscriptions SET status = 'procesando_credenciales' WHERE id = sub.id;
    END IF;
    RETURN;
  END IF;

  IF p_action = 'complete_order' THEN
    SELECT * INTO pending_order FROM public.orders o WHERE o.id = p_id FOR UPDATE;
    IF NOT FOUND OR NOT private.support_can_access_customer(pending_order.user_id) THEN
      RAISE EXCEPTION 'Pedido no disponible' USING ERRCODE = '42501';
    END IF;
    IF pending_order.status = 'completed' THEN RETURN; END IF;
    IF pending_order.status NOT IN ('pending', 'pending_approval', 'processing_credentials') THEN
      RAISE EXCEPTION 'El pedido no está pendiente';
    END IF;
    UPDATE public.orders SET status = 'completed' WHERE id = p_id;
    RETURN;
  END IF;

  IF p_action = 'deliver_gaming' THEN
    SELECT * INTO gaming FROM public.gaming_topup_orders g WHERE g.id = p_id FOR UPDATE;
    IF NOT FOUND OR NOT private.support_can_access_customer(gaming.user_id) THEN
      RAISE EXCEPTION 'Recarga no disponible' USING ERRCODE = '42501';
    END IF;
    IF gaming.status = 'delivered' THEN RETURN; END IF;
    IF gaming.status <> 'processing' OR NOT EXISTS (
      SELECT 1 FROM public.payment_history ph WHERE ph.gaming_order_id = gaming.id AND ph.status = 'approved'
    ) THEN RAISE EXCEPTION 'La recarga necesita un pago aprobado'; END IF;
    delivery_data := coalesce(nullif(btrim(p_detail->>'gift_card_data'), ''), gaming.gift_card_data);
    IF gaming.category = 'gift_card' AND (delivery_data IS NULL OR length(delivery_data) > 4000) THEN
      RAISE EXCEPTION 'Agrega el código de la tarjeta antes de entregarla';
    END IF;
    UPDATE public.gaming_topup_orders SET status = 'delivered', delivered_by = auth.uid(), delivered_at = now(),
      gift_card_data = CASE WHEN category = 'gift_card' THEN delivery_data ELSE gift_card_data END
    WHERE id = p_id;
    RETURN;
  END IF;

  IF p_action NOT IN ('waiting_restock', 'deliver_subscription') OR p_action IS NULL THEN
    RAISE EXCEPTION 'Acción operativa inválida' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO sub FROM public.subscriptions s WHERE s.id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT private.support_can_access_customer(sub.user_id) THEN
    RAISE EXCEPTION 'Suscripción no disponible' USING ERRCODE = '42501';
  END IF;
  IF sub.status NOT IN ('active', 'confirmed', 'procesando_credenciales', 'esperando_reposicion') THEN
    RAISE EXCEPTION 'La suscripción no está lista para gestionar credenciales';
  END IF;
  IF sub.status = 'procesando_credenciales' AND NOT EXISTS (
    SELECT 1 FROM public.payment_history ph WHERE ph.subscription_id = sub.id AND ph.status = 'approved'
  ) THEN RAISE EXCEPTION 'La suscripción necesita un pago aprobado'; END IF;

  item_id := nullif(p_detail->>'item_id', '')::uuid;
  IF item_id IS NOT NULL THEN
    SELECT * INTO component FROM public.combo_subscription_items ci
    WHERE ci.id = item_id AND ci.subscription_id = sub.id FOR UPDATE;
    IF NOT FOUND OR component.status IN ('cancelled', 'expired', 'rejected') THEN RAISE EXCEPTION 'Servicio del combo no disponible'; END IF;
  ELSIF EXISTS (SELECT 1 FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id) THEN
    RAISE EXCEPTION 'Selecciona el servicio del combo';
  END IF;

  IF p_action = 'waiting_restock' THEN
    IF item_id IS NOT NULL THEN
      UPDATE public.combo_subscription_items SET status = 'esperando_reposicion' WHERE id = item_id AND status <> 'esperando_reposicion';
    ELSE
      UPDATE public.subscriptions SET status = 'esperando_reposicion', reposicion_started_at = coalesce(reposicion_started_at, now())
      WHERE id = sub.id AND status <> 'esperando_reposicion';
    END IF;
    RETURN;
  END IF;

  access_email := nullif(btrim(p_detail->>'email'), '');
  access_password := nullif(p_detail->>'password', '');
  access_profile := nullif(btrim(p_detail->>'profile_name'), '');
  access_pin := nullif(btrim(p_detail->>'pin'), '');
  IF length(access_email) > 320 OR length(access_password) > 1024 OR length(access_profile) > 120 OR length(access_pin) > 32 THEN
    RAISE EXCEPTION 'Datos de acceso inválidos';
  END IF;
  IF access_email IS NOT NULL AND access_email IS NOT DISTINCT FROM public._try_decrypt_legacy(
    CASE WHEN item_id IS NULL THEN sub.credential_email ELSE component.credential_email END, private.enc_key()
  ) THEN access_email := NULL; END IF;
  IF access_email IS NOT NULL THEN access_email := encode(pgp_sym_encrypt(access_email, private.enc_key()), 'base64'); END IF;
  IF access_password IS NOT NULL THEN access_password := encode(pgp_sym_encrypt(access_password, private.enc_key()), 'base64'); END IF;

  IF item_id IS NOT NULL THEN
    IF coalesce(access_email, nullif(component.credential_email, ''), access_password, nullif(component.credential_password, '')) IS NULL THEN
      RAISE EXCEPTION 'Agrega los datos de acceso del servicio';
    END IF;
    UPDATE public.combo_subscription_items SET status = 'active',
      credential_email = coalesce(access_email, credential_email), credential_password = coalesce(access_password, credential_password),
      profile_name = coalesce(access_profile, profile_name), profile_pin = coalesce(access_pin, profile_pin),
      credentials_changed_at = now()
    WHERE id = item_id;
    IF EXISTS (SELECT 1 FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id
      AND (ci.status NOT IN ('active', 'confirmed') OR coalesce(nullif(ci.credential_email, ''), nullif(ci.credential_password, '')) IS NULL))
      OR sub.status IN ('active', 'confirmed') THEN RETURN; END IF;
  ELSIF coalesce(access_email, nullif(sub.credential_email, ''), access_password, nullif(sub.credential_password, '')) IS NULL THEN
    RAISE EXCEPTION 'Agrega los datos de acceso de la suscripción';
  END IF;

  resume_days := greatest(floor(extract(epoch FROM now() - coalesce(sub.reposicion_started_at, now())) / 86400)::integer, 0);
  UPDATE public.subscriptions SET status = 'active', reposicion_started_at = NULL,
    credential_email = CASE WHEN item_id IS NULL THEN coalesce(access_email, credential_email) ELSE credential_email END,
    credential_password = CASE WHEN item_id IS NULL THEN coalesce(access_password, credential_password) ELSE credential_password END,
    profile_name = CASE WHEN item_id IS NULL THEN coalesce(access_profile, profile_name) ELSE profile_name END,
    profile_pin = CASE WHEN item_id IS NULL THEN coalesce(access_pin, profile_pin) ELSE profile_pin END,
    next_renewal = CASE WHEN sub.status = 'procesando_credenciales' THEN now() + make_interval(days => sub.duration_days)
      WHEN sub.status = 'esperando_reposicion' THEN sub.next_renewal + make_interval(days => resume_days)
      ELSE sub.next_renewal END
  WHERE id = sub.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_support_activity(
  p_from date, p_through date, p_operator uuid DEFAULT NULL, p_outcome text DEFAULT '', p_offset integer DEFAULT 0
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  IF p_from IS NULL OR p_through IS NULL OR p_through < p_from OR p_through - p_from > 366
    OR coalesce(p_outcome,'') NOT IN ('','approved','rejected','delivered','restock','other') THEN
    RAISE EXCEPTION 'Filtro de supervisión inválido';
  END IF;
  WITH events AS MATERIALIZED (
    SELECT a.id, a.operator_id, coalesce(operator.display_name, operator.email, a.operator_id::text) AS operator_name,
      a.record_id, a.table_name, a.previous_status, a.new_status, a.action, a.created_at, a.commission_percent,
      coalesce(sale.service_name, s.service_name, g.product_name, ci.service_name, o.product_name, 'Registro eliminado') AS service_name,
      CASE
        WHEN a.table_name = 'payment_history' AND a.new_status IN ('approved','rejected') THEN a.new_status
        WHEN a.new_status = 'esperando_reposicion' AND a.previous_status <> a.new_status THEN 'restock'
        WHEN a.previous_status <> a.new_status AND (a.new_status IN ('completed','delivered')
          OR a.table_name IN ('subscriptions','combo_subscription_items') AND a.new_status = 'active'
            AND a.previous_status IN ('procesando_credenciales','esperando_reposicion')) THEN 'delivered'
        ELSE 'other'
      END AS outcome,
      CASE WHEN ph.status = 'approved' AND a.table_name = 'payment_history' AND a.new_status = 'approved' THEN
        CASE WHEN ph.gaming_order_id IS NOT NULL
          THEN coalesce(a.gaming_margin_usd, CASE WHEN a.commission_percent IS NULL
            THEN private.support_gaming_margin(ph.gaming_order_id, ph.amount, ph.notes) END)
          ELSE sale.revenue_usd - sale.cost_usd END
      END AS margin_usd
    FROM public.support_operation_audit a
    JOIN public.profiles operator ON operator.user_id = a.operator_id AND operator.owner_id IS NOT DISTINCT FROM public.current_tenant_owner()
    LEFT JOIN public.payment_history ph ON a.table_name = 'payment_history' AND ph.id = a.record_id
    LEFT JOIN public.streaming_sale_margins sale ON sale.payment_id = ph.id
    LEFT JOIN public.subscriptions s ON s.id = coalesce(ph.subscription_id, CASE WHEN a.table_name = 'subscriptions' THEN a.record_id END)
    LEFT JOIN public.gaming_topup_orders g ON g.id = coalesce(ph.gaming_order_id, CASE WHEN a.table_name = 'gaming_topup_orders' THEN a.record_id END)
    LEFT JOIN public.combo_subscription_items ci ON a.table_name = 'combo_subscription_items' AND ci.id = a.record_id
    LEFT JOIN public.orders o ON a.table_name = 'orders' AND o.id = a.record_id
    WHERE (p_operator IS NULL OR a.operator_id = p_operator)
      AND a.created_at >= p_from::timestamp AT TIME ZONE 'America/Caracas'
      AND a.created_at < (p_through + 1)::timestamp AT TIME ZONE 'America/Caracas'
  ), filtered AS MATERIALIZED (
    SELECT e.*, CASE WHEN e.margin_usd IS NOT NULL AND e.commission_percent IS NOT NULL
      THEN round(greatest(e.margin_usd, 0) * e.commission_percent / 100, 2) END AS commission_usd
    FROM events e WHERE coalesce(p_outcome,'') = '' OR e.outcome = p_outcome
  )
  SELECT jsonb_build_object(
    'summary', (SELECT jsonb_build_object(
      'approved', count(*) FILTER (WHERE outcome = 'approved'),
      'rejected', count(*) FILTER (WHERE outcome = 'rejected'),
      'delivered', count(*) FILTER (WHERE outcome = 'delivered'),
      'restock', count(*) FILTER (WHERE outcome = 'restock'),
      'cost_pending', count(*) FILTER (WHERE outcome = 'approved' AND margin_usd IS NULL),
      'commission_pending', count(*) FILTER (WHERE outcome = 'approved' AND commission_usd IS NULL),
      'margin_usd', sum(margin_usd), 'commission_usd', sum(commission_usd)
    ) FROM filtered),
    'operators', (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.name, p.id), '[]'::jsonb) FROM (
      SELECT DISTINCT operator.user_id AS id, coalesce(operator.display_name, operator.email, operator.user_id::text) AS name
      FROM public.profiles operator WHERE operator.owner_id IS NOT DISTINCT FROM public.current_tenant_owner()
        AND (coalesce(public.has_role(operator.user_id, 'support'::public.app_role), false)
          OR EXISTS (SELECT 1 FROM public.support_operation_audit a WHERE a.operator_id = operator.user_id))
    ) p),
    'rows', (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC, r.id DESC), '[]'::jsonb) FROM (
      SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT 41 OFFSET greatest(coalesce(p_offset, 0), 0)
    ) r)
  ) INTO result;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.support_section_rows(p_section text, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE view_name text; fields text[]; order_key text; source_sql text; result jsonb; skip_rows integer := greatest(coalesce(p_offset, 0), 0);
BEGIN
  IF NOT public.support_has_section(p_section) THEN RAISE EXCEPTION 'Acceso restringido' USING ERRCODE = '42501'; END IF;
  SELECT v.relation, v.fields, v.order_key INTO view_name, fields, order_key
  FROM (VALUES
    ('users', 'profiles', ARRAY['display_name', 'email', 'is_active', 'created_at'], 'created_at'),
    ('purchase-references', 'subscriptions', ARRAY['subscription_code', 'service_name', 'status', 'created_at'], 'created_at'),
    ('sales', 'streaming_sale_margins', ARRAY['service_name', 'sold_at', 'revenue_usd', 'cost_usd'], 'sold_at'),
    ('reseller-ranking', 'reseller_rank', ARRAY['nombre', 'ventas'], 'created_at'),
    ('abandoned-carts', 'abandoned_carts_view', ARRAY['email', 'subtotal', 'updated_at'], 'updated_at'),
    ('activity', 'page_events', ARRAY['event_type', 'created_at'], 'created_at'),
    ('inventory', 'services', ARRAY['name', 'category', 'plan_type', 'price', 'is_available'], 'created_at'),
    ('categories', 'categories', ARRAY['name', 'sort_order'], 'sort_order'),
    ('stock', 'provider_accounts', ARRAY['service_name', 'total_profiles', 'expiry_date', 'is_active'], 'created_at'),
    ('combo-stock', 'combo_stock', ARRAY['servicio', 'disponibles'], 'created_at'),
    ('providers', 'providers', ARRAY['name', 'product_name', 'cost_per_account', 'profiles_per_account', 'is_active'], 'created_at'),
    ('provider-costs', 'provider_costs', ARRAY['service_name', 'tipo', 'cost_per_account', 'cost_per_profile'], 'created_at'),
    ('reseller-pricing', 'reseller_prices', ARRAY['service_id', 'custom_price', 'discount_percent'], 'created_at'),
    ('gaming-inventory', 'gaming_products', ARRAY['game_name', 'package_name', 'price', 'is_available'], 'created_at'),
    ('gaming-provider-costs', 'gaming_provider_costs', ARRAY['gaming_product_id', 'cost_per_unit', 'created_at'], 'created_at'),
    ('gaming-reseller-pricing', 'gaming_reseller_prices', ARRAY['gaming_product_id', 'custom_price', 'discount_percent'], 'created_at'),
    ('bundle-promotions', 'promotion_views', ARRAY['name', 'benefit', 'ends_at', 'status'], 'created_at'),
    ('promo-codes', 'promo_codes', ARRAY['code', 'reward_percentage', 'uses_count', 'is_active'], 'created_at'),
    ('reviews', 'service_reviews', ARRAY['reviewer_display_name', 'rating', 'comment', 'is_approved'], 'created_at'),
    ('payments', 'payment_methods', ARRAY['method_name', 'method_type', 'is_active'], 'sort_order'),
    ('settings', 'app_settings', ARRAY['key', 'value'], 'key'),
    ('deleted-records', 'deleted_records', ARRAY['table_name', 'deleted_at', 'record_id'], 'deleted_at')
  ) AS v(section, relation, fields, order_key) WHERE v.section = p_section;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vista no disponible'; END IF;

  IF p_section = 'combo-stock' THEN
    source_sql := 'SELECT jsonb_build_object(''servicio'', s.name, ''disponibles'', c.profiles_available) AS row
      FROM public.get_combo_stock() c JOIN public.services s ON s.id = c.combo_service_id
      WHERE s.owner_id IS NOT DISTINCT FROM public.current_tenant_owner()';
    order_key := 'servicio';
  ELSIF p_section = 'reseller-ranking' THEN
    RETURN (SELECT coalesce(jsonb_agg(r.item ORDER BY r.sales DESC, r.id), '[]'::jsonb) FROM (
      SELECT jsonb_build_object('nombre', coalesce(p.display_name, p.email), 'ventas', count(*)) AS item,
        count(*) AS sales, p.user_id AS id
      FROM public.payment_history ph JOIN public.profiles p ON p.user_id = ph.user_id
      WHERE ph.status = 'approved' AND NOT coalesce(ph.is_renewal, false)
        AND ph.created_at >= date_trunc('month', now() AT TIME ZONE 'America/Caracas') AT TIME ZONE 'America/Caracas'
        AND private.support_can_access_customer(p.user_id) AND public.has_role(p.user_id, 'reseller'::public.app_role)
      GROUP BY p.user_id, p.display_name, p.email ORDER BY sales DESC, id LIMIT 41 OFFSET skip_rows
    ) r);
  ELSIF p_section = 'bundle-promotions' THEN
    source_sql := 'SELECT jsonb_build_object(''name'', coalesce(p.headline, s.name), ''benefit'', p.discount_percentage || '' %'', ''status'', CASE WHEN p.is_active THEN ''Activa'' ELSE ''Inactiva'' END, ''created_at'', p.created_at) AS row
      FROM public.bundle_promotions p JOIN public.services s ON s.id = p.reward_service_id WHERE s.owner_id IS NOT DISTINCT FROM public.current_tenant_owner()
      UNION ALL SELECT jsonb_build_object(''name'', coalesce(p.label, s.name), ''benefit'', p.promo_price || '' USD'', ''status'', p.status, ''ends_at'', p.ends_at, ''created_at'', p.created_at)
      FROM public.service_price_promotions p JOIN public.services s ON s.id = p.service_id WHERE s.owner_id IS NOT DISTINCT FROM public.current_tenant_owner()';
  ELSE
    source_sql := format('SELECT to_jsonb(t) AS row FROM public.%I t', view_name);
  END IF;

  -- A fixed allowlist defines both the relation and fields. In particular,
  -- do not include arbitrary settings, deleted row contents, or credentials.
  EXECUTE format($query$
    SELECT coalesce(jsonb_agg((SELECT jsonb_object_agg(f, item.row->f) FROM unnest($1::text[]) f)
      ORDER BY item.row->>$2 DESC NULLS LAST, item.row->>'id'), '[]'::jsonb)
    FROM (
      SELECT row FROM (%s) available
      WHERE (NOT row ? 'owner_id' OR row->>'owner_id' IS NOT DISTINCT FROM public.current_tenant_owner()::text)
        AND ($3 NOT IN ('users','purchase-references','sales','abandoned-carts','activity','reviews','deleted-records')
          OR private.support_can_access_customer((row->>'user_id')::uuid))
        AND ($3 <> 'settings' OR row->>'key' = ANY(ARRAY['usd_ves_rate','usd_ves_rate_auto','maintenance_mode',
          'business_hours_enabled','business_hours_open','business_hours_close','discount_enabled','discount_percentage','binance_pay_discount_percentage']))
        AND ($3 <> 'promo-codes' OR row->>'deleted_at' IS NULL)
      ORDER BY row->>$2 DESC NULLS LAST, row->>'id' LIMIT 41 OFFSET $4
    ) item
  $query$, source_sql) INTO result USING fields, order_key, p_section, skip_rows;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.support_receipt_details(p_payment_ids uuid[])
RETURNS TABLE(id uuid, title text, receipt_url text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.support_has_section('receipts') THEN RAISE EXCEPTION 'Acceso restringido' USING ERRCODE = '42501'; END IF;
  IF cardinality(p_payment_ids) > 40 THEN RAISE EXCEPTION 'Se admiten hasta 40 comprobantes por consulta'; END IF;
  RETURN QUERY
  SELECT ph.id, coalesce(s.service_name, g.product_name, 'Pago'),
    CASE WHEN ph.status = 'pending_approval' THEN coalesce(s.receipt_url, g.receipt_url) END
  FROM public.payment_history ph
  LEFT JOIN public.subscriptions s ON s.id = ph.subscription_id AND s.user_id = ph.user_id
  LEFT JOIN public.gaming_topup_orders g ON g.id = ph.gaming_order_id AND g.user_id = ph.user_id
  WHERE ph.id = ANY(p_payment_ids) AND private.support_can_access_customer(ph.user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.support_receipt_details(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_receipt_details(uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION private.support_default_sections() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.support_my_sections(), public.support_has_section(text), public.admin_support_members(),
  public.admin_save_support_access(uuid,text[],numeric), public.admin_support_activity(date,date,uuid,text,integer),
  public.support_section_rows(text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_my_sections(), public.support_has_section(text), public.admin_support_members(),
  public.admin_save_support_access(uuid,text[],numeric), public.admin_support_activity(date,date,uuid,text,integer),
  public.support_section_rows(text,integer) TO authenticated;

DO $$
BEGIN
  IF to_regprocedure('private.notify_support_workspace()') IS NOT NULL THEN
    EXECUTE 'CREATE OR REPLACE TRIGGER support_permissions_changed AFTER INSERT OR UPDATE OR DELETE ON private.support_access
      FOR EACH STATEMENT EXECUTE FUNCTION private.notify_support_workspace()';
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
