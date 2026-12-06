BEGIN;

-- Take the locks for policy and trigger DDL before modifying the live schema.
-- A failed NOWAIT attempt releases every lock from that attempt before retrying.
SET LOCAL lock_timeout = '3s';

CREATE TEMP TABLE support_restricted_tables ON COMMIT DROP AS
SELECT c.relname
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND (
  c.relname ~ '(cost|margin|profit|commission|api_key)' OR c.relname IN (
    'app_settings', 'deleted_records', 'providers', 'provider_accounts', 'provider_profiles', 'provider_portals',
    'provider_submissions', 'binance_payments', 'cart_snapshots', 'reseller_prices', 'reseller_price_defaults',
    'gaming_reseller_prices', 'gaming_reseller_price_defaults', 'reseller_catalog_prices', 'gaming_reseller_catalog_prices',
    'reseller_message_templates', 'payment_methods', 'whatsapp_bot_config', 'whatsapp_outbox', 'tenant_owners'
  )
);

DO $$
DECLARE
  targets text;
BEGIN
  SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY n.nspname, c.relname)
  INTO targets
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE (
    n.nspname = 'public' AND (
      c.relname IN ('orders', 'payment_history', 'subscriptions', 'combo_subscription_items',
        'gaming_topup_orders', 'user_roles', 'support_operation_audit')
      OR c.relname IN (SELECT relname FROM pg_temp.support_restricted_tables)
    )
  ) OR (n.nspname = 'storage' AND c.relname = 'objects');

  FOR attempt IN 1..8 LOOP
    BEGIN
      EXECUTE 'LOCK TABLE ' || targets || ' IN ACCESS EXCLUSIVE MODE NOWAIT';
      RETURN;
    EXCEPTION WHEN lock_not_available THEN
      IF attempt = 8 THEN
        RAISE EXCEPTION USING
          ERRCODE = '55P03',
          MESSAGE = 'Hay actividad concurrente en las tablas de Soporte',
          DETAIL = SQLERRM,
          HINT = 'Vuelve a ejecutar la migración completa cuando haya menos actividad.';
      END IF;
    END;
    PERFORM pg_sleep(0.25);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_support_only()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.has_role(auth.uid(), 'support'::public.app_role), false)
    AND NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_support()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) OR (
    public.is_support_only() AND EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.is_active IS DISTINCT FROM false
    )
  );
$$;

REVOKE ALL ON FUNCTION public.is_support_only(), public.is_admin_or_support() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_support_only(), public.is_admin_or_support() TO authenticated;

CREATE OR REPLACE FUNCTION private.support_can_access_customer(p_customer uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_customer IS NOT NULL AND public.is_admin_or_support() AND (
    NOT public.is_support_only() OR (
      EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = p_customer
        AND p.owner_id IS NOT DISTINCT FROM public.current_tenant_owner())
      AND NOT coalesce(public.has_role(p_customer, 'admin'::public.app_role), false)
      AND NOT coalesce(public.has_role(p_customer, 'support'::public.app_role), false)
    )
  );
$$;

REVOKE ALL ON FUNCTION private.support_can_access_customer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.support_can_access_customer(uuid) TO authenticated;

-- Restrictive policies also narrow pre-existing permissive grants on these tables.
DO $$
DECLARE item record;
BEGIN
  FOR item IN SELECT relname FROM pg_temp.support_restricted_tables ORDER BY relname
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', item.relname);
    EXECUTE format('DROP POLICY IF EXISTS support_restricted ON public.%I', item.relname);
    EXECUTE format('CREATE POLICY support_restricted ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT public.is_support_only()) WITH CHECK (NOT public.is_support_only())', item.relname);
  END LOOP;
END;
$$;

DO $$
DECLARE
  target text;
  scope text;
BEGIN
  FOREACH target IN ARRAY ARRAY['orders', 'payment_history', 'subscriptions', 'combo_subscription_items', 'gaming_topup_orders'] LOOP
    scope := CASE WHEN target = 'combo_subscription_items' THEN
      'EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.id = subscription_id AND private.support_can_access_customer(s.user_id))'
    ELSE 'private.support_can_access_customer(user_id)' END;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target);
    EXECUTE format('DROP POLICY IF EXISTS support_read ON public.%I', target);
    EXECUTE format('DROP POLICY IF EXISTS support_update ON public.%I', target);
    EXECUTE format('DROP POLICY IF EXISTS support_customer_scope ON public.%I', target);
    EXECUTE format('CREATE POLICY support_customer_scope ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT public.is_support_only() OR %s) WITH CHECK (NOT public.is_support_only() OR %s)', target, scope, scope);
    EXECUTE format('CREATE POLICY support_read ON public.%I FOR SELECT TO authenticated USING (public.is_support_only() AND %s)', target, scope);
    EXECUTE format('CREATE POLICY support_update ON public.%I FOR UPDATE TO authenticated USING (public.is_support_only() AND %s) WITH CHECK (public.is_support_only() AND %s)', target, scope, scope);
  END LOOP;

  FOREACH target IN ARRAY ARRAY['orders', 'payment_history', 'subscriptions', 'combo_subscription_items', 'gaming_topup_orders', 'user_roles'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS support_no_insert ON public.%I', target);
    EXECUTE format('DROP POLICY IF EXISTS support_no_delete ON public.%I', target);
    EXECUTE format('CREATE POLICY support_no_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (NOT public.is_support_only())', target);
    EXECUTE format('CREATE POLICY support_no_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (NOT public.is_support_only())', target);
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS support_roles_own ON public.user_roles;
CREATE POLICY support_roles_own ON public.user_roles AS RESTRICTIVE FOR SELECT TO authenticated
USING (NOT public.is_support_only() OR user_id = auth.uid());
DROP POLICY IF EXISTS support_roles_no_update ON public.user_roles;
CREATE POLICY support_roles_no_update ON public.user_roles AS RESTRICTIVE FOR UPDATE TO authenticated
USING (NOT public.is_support_only()) WITH CHECK (NOT public.is_support_only());

DROP POLICY IF EXISTS support_receipts_read ON storage.objects;
CREATE POLICY support_receipts_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'receipts' AND public.is_support_only() AND public.is_admin_or_support());
DROP POLICY IF EXISTS support_receipts_update ON storage.objects;
CREATE POLICY support_receipts_update ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'receipts' AND public.is_support_only() AND public.is_admin_or_support())
WITH CHECK (bucket_id = 'receipts' AND public.is_support_only() AND public.is_admin_or_support());
DROP POLICY IF EXISTS support_receipts_update_scope ON storage.objects;
CREATE POLICY support_receipts_update_scope ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
USING (NOT public.is_support_only() OR (bucket_id = 'receipts' AND public.is_admin_or_support()))
WITH CHECK (NOT public.is_support_only() OR (bucket_id = 'receipts' AND public.is_admin_or_support()));
DROP POLICY IF EXISTS support_receipts_no_delete ON storage.objects;
CREATE POLICY support_receipts_no_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
USING (bucket_id <> 'receipts' OR NOT public.is_support_only());

CREATE TABLE IF NOT EXISTS public.support_operation_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL,
  table_name text NOT NULL,
  record_id uuid NOT NULL,
  previous_status text NOT NULL,
  new_status text NOT NULL,
  action text NOT NULL DEFAULT 'status_changed',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_operation_audit_operator_date_idx
  ON public.support_operation_audit (operator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_operation_audit_date_idx ON public.support_operation_audit (created_at DESC);
ALTER TABLE public.support_operation_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_operation_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.support_operation_audit TO authenticated;
DROP POLICY IF EXISTS support_audit_admin_read ON public.support_operation_audit;
CREATE POLICY support_audit_admin_read ON public.support_operation_audit FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin'::public.app_role));
DROP TRIGGER IF EXISTS archive_deleted_support_operation_audit ON public.support_operation_audit;
CREATE TRIGGER archive_deleted_support_operation_audit AFTER DELETE ON public.support_operation_audit
FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();

CREATE OR REPLACE FUNCTION private.audit_support_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.is_support_only() THEN
    INSERT INTO public.support_operation_audit (operator_id, table_name, record_id, previous_status, new_status, action)
    VALUES (auth.uid(), TG_TABLE_NAME, NEW.id, OLD.status, NEW.status, TG_ARGV[0]);
  END IF;
  RETURN NEW;
END;
$$;

-- Direct requests can edit operational metadata. Status, prices, identities,
-- credentials and assignments are written only by the validated RPCs below.
CREATE OR REPLACE FUNCTION public.guard_support_direct_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE editable text[];
BEGIN
  IF current_user <> 'authenticated' OR NOT public.is_support_only() THEN RETURN NEW; END IF;
  IF NOT public.is_admin_or_support() THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  editable := CASE TG_TABLE_NAME
    WHEN 'subscriptions' THEN ARRAY['client_phone', 'updated_at']
    WHEN 'gaming_topup_orders' THEN ARRAY['admin_notes', 'updated_at']
    ELSE ARRAY['updated_at'] END;
  IF (to_jsonb(NEW) - editable) IS DISTINCT FROM (to_jsonb(OLD) - editable) THEN
    RAISE EXCEPTION 'Usa una acción operativa para actualizar este registro' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.audit_support_status(), public.guard_support_direct_update() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['orders', 'payment_history', 'subscriptions', 'combo_subscription_items', 'gaming_topup_orders'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS a_guard_support_direct_update ON public.%I', target);
    EXECUTE format('CREATE TRIGGER a_guard_support_direct_update BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_support_direct_update()', target);
    EXECUTE format('DROP TRIGGER IF EXISTS audit_support_status ON public.%I', target);
    EXECUTE format('CREATE TRIGGER audit_support_status AFTER UPDATE OF status ON public.%I FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION private.audit_support_status(''status_changed'')', target);
  END LOOP;
END;
$$;

DO $$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['subscriptions', 'combo_subscription_items'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS audit_support_credentials ON public.%I', target);
    EXECUTE format('CREATE TRIGGER audit_support_credentials AFTER UPDATE OF credential_email, credential_password, profile_name, profile_pin ON public.%I FOR EACH ROW WHEN (OLD.status IS NOT DISTINCT FROM NEW.status AND ROW(OLD.credential_email, OLD.credential_password, OLD.profile_name, OLD.profile_pin) IS DISTINCT FROM ROW(NEW.credential_email, NEW.credential_password, NEW.profile_name, NEW.profile_pin)) EXECUTE FUNCTION private.audit_support_status(''credentials_updated'')', target);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_support_role(p_user_id uuid, p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'Solo un administrador puede asignar o revocar Soporte' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_enabled IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'Usuario inválido';
  END IF;
  IF p_enabled THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (p_user_id, 'support') ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.user_roles WHERE user_id = p_user_id AND role = 'support';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.support_customers(p_search text DEFAULT '', p_offset integer DEFAULT 0)
RETURNS TABLE(user_id uuid, display_name text, email text, phone text, is_active boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin_or_support() THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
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

CREATE OR REPLACE FUNCTION public.support_subscription_access(p_subscription_id uuid)
RETURNS TABLE(item_id uuid, service_name text, status text, access_email text,
  has_password boolean, profile_name text, has_pin boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE sub public.subscriptions%ROWTYPE;
BEGIN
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
  IF NOT public.is_admin_or_support() THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;

  IF p_action = 'approve_receipt' THEN
    SELECT * INTO payment FROM public.payment_history ph WHERE ph.id = p_id FOR UPDATE;
    IF NOT FOUND OR NOT private.support_can_access_customer(payment.user_id) THEN
      RAISE EXCEPTION 'Comprobante no disponible' USING ERRCODE = '42501';
    END IF;
    IF payment.status = 'approved' THEN RETURN; END IF;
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
        IF coalesce(days, sub.duration_days, 0) <= 0 THEN RAISE EXCEPTION 'No se encontró la duración de renovación'; END IF;
      END IF;
    ELSE
      RAISE EXCEPTION 'Vincula el comprobante a una suscripción o recarga';
    END IF;

    IF receipt IS NULL THEN RAISE EXCEPTION 'El pago no tiene comprobante adjunto'; END IF;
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

REVOKE ALL ON FUNCTION public.admin_set_support_role(uuid, boolean), public.support_customers(text, integer),
  public.support_subscription_access(uuid), public.support_operate(text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_support_role(uuid, boolean), public.support_customers(text, integer),
  public.support_subscription_access(uuid), public.support_operate(text, uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.prevent_subscription_sensitive_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin_or_support() THEN
    RETURN NEW;
  END IF;

  NEW.service_id := OLD.service_id;
  NEW.service_name := OLD.service_name;
  NEW.user_id := OLD.user_id;
  NEW.credential_email := OLD.credential_email;
  NEW.credential_password := OLD.credential_password;
  NEW.provider_account_id := OLD.provider_account_id;
  NEW.custom_price := OLD.custom_price;
  NEW.discount_percentage := OLD.discount_percentage;
  NEW.promo_code_id := OLD.promo_code_id;
  NEW.duration_days := OLD.duration_days;
  NEW.next_renewal := OLD.next_renewal;
  NEW.last_renewal := OLD.last_renewal;
  NEW.reposicion_started_at := OLD.reposicion_started_at;
  NEW.subscription_code := OLD.subscription_code;

  -- A client can name their own live profile. The PIN and resale price
  -- remain editable only by the reseller under their existing permissions.
  IF NOT public.has_role(auth.uid(), 'reseller') THEN
    IF OLD.user_id IS DISTINCT FROM auth.uid() OR OLD.status NOT IN ('active', 'confirmed', 'renewal_requested')
      OR OLD.next_renewal IS NULL OR OLD.next_renewal <= now()
      OR nullif(btrim(NEW.profile_name), '') IS NULL OR length(btrim(NEW.profile_name)) > 120 THEN
      NEW.profile_name := OLD.profile_name;
    END IF;
    NEW.profile_pin := OLD.profile_pin;
    NEW.reseller_sale_price := OLD.reseller_sale_price;
  END IF;

  -- A customer can only put their own subscription into a "requested" state;
  -- only an admin can activate/confirm it.
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status NOT IN ('pending_approval', 'cancelled', 'renewal_requested') THEN
    NEW.status := OLD.status;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.track_binance_manual_subscription_delivery()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  payment_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin_or_support() THEN RETURN NEW; END IF;

  SELECT ph.merchant_payment_id INTO payment_id
  FROM public.payment_history ph JOIN public.binance_payments p ON p.id = ph.merchant_payment_id
  WHERE ph.subscription_id = NEW.id AND ph.status = 'approved' AND p.status = 'paid'
    AND p.delivery_lines @> jsonb_build_array(jsonb_build_object('subscription_id', NEW.id, 'manual_delivery', true))
  LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;

  IF TG_WHEN = 'BEFORE' THEN
    IF OLD.status = 'esperando_reposicion' THEN RETURN NEW; END IF;
    IF NEW.next_renewal IS NULL OR (NEW.next_renewal AT TIME ZONE 'America/Caracas')::date
      IS NOT DISTINCT FROM (OLD.next_renewal AT TIME ZONE 'America/Caracas')::date THEN
      NEW.next_renewal := now() + make_interval(days => NEW.duration_days);
    END IF;
    RETURN NEW;
  END IF;

  UPDATE public.combo_subscription_items SET status = 'active'
  WHERE subscription_id = NEW.id AND status = 'procesando_credenciales';

  -- Lock the parent so finishing the last two components concurrently can close it once.
  PERFORM 1 FROM public.binance_payments WHERE id = payment_id FOR UPDATE;
  UPDATE public.binance_payments p SET delivery_status = 'delivered'
  WHERE p.id = payment_id AND p.delivery_status = 'awaiting_credentials'
    AND NOT private.binance_manual_delivery_open(p.delivery_lines);
  INSERT INTO public.delivered_orders_log (kind, ref_id)
  SELECT 'streaming', NEW.id WHERE NOT EXISTS (
    SELECT 1 FROM public.delivered_orders_log WHERE kind = 'streaming' AND ref_id = NEW.id
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS binance_manual_subscription_start ON public.subscriptions;
CREATE TRIGGER binance_manual_subscription_start BEFORE UPDATE OF status ON public.subscriptions
FOR EACH ROW WHEN (OLD.status = 'procesando_credenciales' AND NEW.status IN ('active', 'confirmed'))
EXECUTE FUNCTION private.track_binance_manual_subscription_delivery();

DROP TRIGGER IF EXISTS binance_manual_subscription_delivered ON public.subscriptions;
CREATE TRIGGER binance_manual_subscription_delivered AFTER UPDATE OF status ON public.subscriptions
FOR EACH ROW WHEN (OLD.status IN ('procesando_credenciales', 'esperando_reposicion') AND NEW.status IN ('active', 'confirmed'))
EXECUTE FUNCTION private.track_binance_manual_subscription_delivery();

CREATE OR REPLACE FUNCTION public.support_update_customer_contact(p_user_id uuid, p_display_name text, p_phone text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  display text := nullif(btrim(p_display_name), '');
  phone_number text := nullif(btrim(p_phone), '');
BEGIN
  IF NOT private.support_can_access_customer(p_user_id) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  IF length(display) > 120 OR (phone_number IS NOT NULL AND phone_number !~ '^\+[0-9]{7,15}$') THEN
    RAISE EXCEPTION 'Indica un teléfono con código internacional y un nombre de hasta 120 caracteres' USING ERRCODE = '22023';
  END IF;
  UPDATE public.profiles SET display_name = display, phone = phone_number, profile_phone = phone_number
  WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.support_update_customer_contact(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_update_customer_contact(uuid, text, text) TO authenticated;

-- Some existing finance or configuration RPCs run with elevated privileges.
-- Preserve their signatures and grants while checking the operator before calling them.
DO $$
DECLARE
  fn record;
  privilege record;
  params text;
BEGIN
  FOR fn IN
    SELECT p.*, pg_get_function_arguments(p.oid) AS args,
      pg_get_function_identity_arguments(p.oid) AS identity_args, pg_get_function_result(p.oid) AS result
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.prosecdef
      AND p.proname IN ('get_subscription_cost_batch', 'get_subscription_profit_batch',
        'get_reseller_ranking', 'get_reseller_demo_prices', 'reseller_catalog_prices',
        'gaming_reseller_catalog_prices', '_whatsapp_bot_setting', '_whatsapp_bot_set_setting')
      AND NOT EXISTS (SELECT 1 FROM pg_proc i JOIN pg_namespace ni ON ni.oid = i.pronamespace
        WHERE ni.nspname = 'private' AND i.proname = p.proname AND i.proargtypes = p.proargtypes)
  LOOP
    SELECT coalesce(string_agg('$' || i, ', ' ORDER BY i), '') INTO params FROM generate_series(1, fn.pronargs) i;
    EXECUTE format('ALTER FUNCTION public.%I(%s) SET SCHEMA private', fn.proname, fn.identity_args);
    EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.identity_args);
    EXECUTE format(
      'CREATE FUNCTION public.%I(%s) RETURNS %s LANGUAGE plpgsql SECURITY DEFINER SET search_path = %L AS %L',
      fn.proname, fn.args, fn.result, '',
      'BEGIN IF public.is_support_only() THEN RAISE EXCEPTION ''Acceso restringido'' USING ERRCODE = ''42501''; END IF; '
      || CASE WHEN fn.proretset THEN format('RETURN QUERY SELECT * FROM private.%I(%s);', fn.proname, params)
           WHEN fn.result = 'void' THEN format('PERFORM private.%I(%s);', fn.proname, params)
           ELSE format('RETURN private.%I(%s);', fn.proname, params) END || ' END;'
    );
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated, service_role', fn.proname, fn.identity_args);
    FOR privilege IN SELECT * FROM aclexplode(coalesce(fn.proacl, acldefault('f', fn.proowner))) WHERE privilege_type = 'EXECUTE' LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO %s%s', fn.proname, fn.identity_args,
        CASE WHEN privilege.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(privilege.grantee)) END,
        CASE WHEN privilege.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END);
    END LOOP;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
