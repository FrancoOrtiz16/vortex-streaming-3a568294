BEGIN;

ALTER TABLE public.binance_payments
  DROP CONSTRAINT IF EXISTS binance_payments_delivery_status_check,
  ADD CONSTRAINT binance_payments_delivery_status_check
    CHECK (delivery_status IN ('pending', 'manual', 'delivered', 'awaiting_credentials'));

CREATE OR REPLACE FUNCTION public.prepare_binance_checkout(p_id uuid, p_lines jsonb, p_total numeric)
RETURNS public.binance_payments
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  buyer uuid := auth.uid();
  entry jsonb;
  plan public.services%ROWTYPE;
  priced_plan public.services%ROWTYPE;
  sub public.subscriptions%ROWTYPE;
  payment public.binance_payments%ROWTYPE;
  lines jsonb := '[]';
  subscriptions uuid[] := '{}';
  price numeric;
  total numeric := 0;
  days integer;
  base_days integer;
  quantity integer;
  renewal_id uuid;
  price_variant uuid;
  prepared_sub_id uuid;
  components jsonb;
  manual_delivery boolean;
  needs_email boolean;
  needs_password boolean;
  requested_email text;
  requested_password_encrypted text;
  override record;
BEGIN
  IF buyer IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('merchant checkout:' || buyer, 0));
  SELECT * INTO payment FROM public.binance_payments WHERE id = p_id AND user_id = buyer;
  IF FOUND THEN RETURN payment; END IF;
  IF (SELECT count(*) FROM public.binance_payments b WHERE b.user_id = buyer
    AND b.delivery_lines IS NOT NULL AND b.created_at >= now() - interval '1 minute') >= 5
    THEN RAISE EXCEPTION 'Demasiados intentos. Espera un momento.'; END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 30
    THEN RAISE EXCEPTION 'Carrito inválido'; END IF;

  FOR entry IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    renewal_id := (entry->>'subscription_id')::uuid;
    quantity := (entry->>'quantity')::integer;
    IF quantity IS NULL OR quantity NOT BETWEEN 1 AND 30 OR cardinality(subscriptions) + quantity > 30
      THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;
    IF renewal_id IS NOT NULL THEN
      SELECT * INTO STRICT sub FROM public.subscriptions
        WHERE id = renewal_id AND user_id = buyer AND status IN ('active', 'expired', 'renewal_requested') FOR UPDATE;
      IF quantity <> 1 OR renewal_id = ANY(subscriptions) OR EXISTS (
        SELECT 1 FROM public.binance_payments b WHERE b.user_id = buyer AND renewal_id = ANY(b.subscription_ids)
          AND b.delivery_lines IS NOT NULL
          AND (b.status = 'pending' OR (b.status = 'paid' AND b.delivery_status IN ('pending', 'manual')))
      ) THEN RAISE EXCEPTION 'La suscripción ya tiene una renovación en proceso'; END IF;
    END IF;
    IF renewal_id IS NOT NULL AND sub.service_id IS NULL THEN
      -- A legacy subscription may lack a catalog ID. Resolve only an unambiguous exact match.
      SELECT * INTO STRICT plan FROM public.services
      WHERE owner_id IS NOT DISTINCT FROM public.current_tenant_owner()
        AND lower(btrim(name)) = lower(btrim(sub.service_name));
    ELSE
      SELECT * INTO STRICT plan FROM public.services WHERE owner_id IS NOT DISTINCT FROM public.current_tenant_owner()
        AND id = CASE WHEN renewal_id IS NULL THEN (entry->>'service_id')::uuid ELSE sub.service_id END;
    END IF;
    IF renewal_id IS NULL THEN
      IF plan.manual_out_of_stock OR plan.is_upcoming OR NOT plan.is_available THEN
        RAISE EXCEPTION 'Este servicio no está disponible para compra';
      END IF;
      IF coalesce((SELECT lower(btrim(value)) FROM public.app_settings WHERE key = 'maintenance_mode'), '') = 'true'
        AND NOT coalesce(public.has_role(buyer, 'admin'), false) THEN
        RAISE EXCEPTION 'Estamos en mantenimiento. Solo puedes pagar renovaciones';
      END IF;
      IF EXISTS (SELECT 1 FROM public.bundle_promotions b WHERE b.is_active AND b.reward_service_id = plan.id)
        THEN RAISE EXCEPTION 'Estas promociones requieren verificación manual'; END IF;
    ELSIF NOT plan.is_renewable THEN
      RAISE EXCEPTION 'Este plan no admite renovaciones';
    END IF;

    base_days := public.plan_type_days(plan.plan_type, plan.duration_days);
    days := coalesce((entry->>'days')::integer, base_days);
    IF base_days IS NULL OR base_days <= 0 OR days IS NULL OR (days <> base_days AND days NOT IN (15, 30, 90, 180, 365, 540))
      OR (renewal_id IS NULL AND days < base_days) THEN RAISE EXCEPTION 'Duración inválida'; END IF;
    price_variant := CASE WHEN days <> base_days THEN public.renewal_plan_variant(plan.id, days) END;
    SELECT * INTO STRICT priced_plan FROM public.services WHERE id = coalesce(price_variant, plan.id);
    price := priced_plan.price;
    IF public.has_role(buyer, 'reseller') THEN
      SELECT custom_price, discount_percent INTO override FROM (
        SELECT r.custom_price, r.discount_percent, 0 AS priority FROM public.reseller_prices r
          WHERE r.reseller_id = buyer AND r.service_id = priced_plan.id
        UNION ALL
        SELECT d.custom_price, d.discount_percent, 1 FROM public.reseller_price_defaults d WHERE d.service_id = priced_plan.id
      ) options WHERE custom_price IS NOT NULL OR discount_percent IS NOT NULL ORDER BY priority LIMIT 1;
      price := coalesce(override.custom_price,
        coalesce(priced_plan.promo_regular_price, priced_plan.price) * (1 - coalesce(override.discount_percent, 0) / 100));
      IF priced_plan.promo_regular_price IS NOT NULL THEN price := least(price, priced_plan.price); END IF;
    END IF;
    IF price_variant IS NULL THEN price := price * days / base_days; END IF;
    price := round(price, 2);
    IF price IS NULL OR price <= 0 THEN RAISE EXCEPTION 'Precio inválido'; END IF;

    components := '[]'::jsonb;
    needs_email := renewal_id IS NULL AND plan.requires_email;
    needs_password := renewal_id IS NULL AND plan.requires_password;
    IF plan.category = 'Combos' THEN
      IF renewal_id IS NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.combo_items WHERE combo_service_id = plan.id)
          OR EXISTS (SELECT 1 FROM public.combo_items ci LEFT JOIN public.services part ON part.id = ci.included_service_id
            WHERE ci.combo_service_id = plan.id AND (part.id IS NULL OR part.manual_out_of_stock OR part.category = 'Combos'))
          THEN RAISE EXCEPTION 'El combo no está disponible para compra'; END IF;
        SELECT jsonb_agg(jsonb_build_array(part.id, part.name, ci.sort_order) ORDER BY ci.sort_order, ci.id),
          needs_email OR coalesce(bool_or(part.requires_email), false),
          needs_password OR coalesce(bool_or(part.requires_password), false)
          INTO components, needs_email, needs_password
        FROM public.combo_items ci JOIN public.services part ON part.id = ci.included_service_id
        WHERE ci.combo_service_id = plan.id;
      ELSE
        SELECT coalesce(jsonb_agg(jsonb_build_array(ci.id, ci.service_id, ci.service_name) ORDER BY ci.id), '[]'::jsonb)
          INTO components FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id;
      END IF;
    END IF;
    manual_delivery := renewal_id IS NULL AND (NOT plan.automatic_delivery OR needs_email OR needs_password);
    requested_email := NULL;
    requested_password_encrypted := NULL;
    IF needs_email THEN
      requested_email := nullif(btrim(entry->>'requested_email'), '');
      IF requested_email IS NULL OR length(requested_email) > 320
        OR requested_email !~ '^[^[:space:]@]+@[^[:space:]@]+$' THEN
        RAISE EXCEPTION 'Agrega el correo solicitado para % antes de pagar', plan.name;
      END IF;
    END IF;
    IF needs_password THEN
      IF nullif(entry->>'requested_password', '') IS NULL OR length(entry->>'requested_password') > 1024 THEN
        RAISE EXCEPTION 'Agrega la contraseña solicitada para % antes de pagar', plan.name;
      END IF;
      requested_password_encrypted := encode(pgp_sym_encrypt(entry->>'requested_password', private.enc_key()), 'base64');
    END IF;
    FOR unit IN 1..quantity
    LOOP
      prepared_sub_id := coalesce(renewal_id, gen_random_uuid());
      subscriptions := array_append(subscriptions, prepared_sub_id);
      lines := lines || jsonb_build_array(jsonb_build_object(
        'subscription_id', prepared_sub_id, 'service_id', plan.id, 'renewal', renewal_id IS NOT NULL, 'days', days,
        'base_expiry', CASE WHEN renewal_id IS NOT NULL THEN sub.next_renewal END,
        'base_days', base_days, 'amount', price, 'renewal_service_id', CASE WHEN renewal_id IS NOT NULL THEN price_variant END,
        'components', components, 'manual_delivery', manual_delivery,
        'requested_email', requested_email, 'requested_password_encrypted', requested_password_encrypted
      ));
      total := total + price;
    END LOOP;
  END LOOP;
  IF total IS DISTINCT FROM p_total OR total > 100000 THEN
    RAISE EXCEPTION 'El precio del servidor difiere del carrito. Actualiza el carrito o envía un comprobante.';
  END IF;

  INSERT INTO public.binance_payments (id, user_id, merchant_trade_no, amount, currency, status, subscription_ids, delivery_lines, delivery_status)
  VALUES (p_id, buyer, replace(p_id::text, '-', ''), total, 'USDT', 'pending', subscriptions, lines, 'pending')
  RETURNING * INTO payment;
  RETURN payment;
END;
$$;

CREATE OR REPLACE FUNCTION private.binance_manual_delivery_open(p_lines jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) line
    LEFT JOIN public.subscriptions s ON s.id = (line->>'subscription_id')::uuid
    WHERE line->>'manual_delivery' = 'true' AND coalesce(s.status, '') NOT IN ('active', 'confirmed')
  );
$$;

CREATE OR REPLACE FUNCTION private.queue_binance_manual_delivery(p_payment public.binance_payments)
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  line jsonb;
  plan public.services%ROWTYPE;
  sub_id uuid;
  days integer;
  queued boolean := false;
  secret text;
BEGIN
  FOR line IN SELECT value FROM jsonb_array_elements(p_payment.delivery_lines)
    WHERE value->>'manual_delivery' = 'true' ORDER BY value->>'subscription_id'
  LOOP
    sub_id := (line->>'subscription_id')::uuid;
    IF EXISTS (SELECT 1 FROM public.payment_history ph
      WHERE ph.merchant_payment_id = p_payment.id AND ph.subscription_id = sub_id) THEN
      CONTINUE;
    END IF;

    SELECT * INTO STRICT plan FROM public.services WHERE id = (line->>'service_id')::uuid;
    days := (line->>'days')::integer;
    INSERT INTO public.subscriptions (id, user_id, owner_id, service_id, service_name, next_renewal,
      duration_days, purchase_days, status, custom_price, requested_email, requested_password)
    VALUES (sub_id, p_payment.user_id, plan.owner_id, plan.id, plan.name, now() + make_interval(days => days),
      days, CASE WHEN (line->>'base_days')::integer <> days THEN days END, 'procesando_credenciales',
      (line->>'amount')::numeric, line->>'requested_email',
      CASE WHEN line->>'requested_password_encrypted' IS NOT NULL
        THEN public._try_decrypt_legacy(line->>'requested_password_encrypted', private.enc_key()) END);

    INSERT INTO public.combo_subscription_items (subscription_id, service_id, service_name, sort_order, status)
    SELECT sub_id, (part->>0)::uuid, part->>1, (part->>2)::integer, 'procesando_credenciales'
    FROM jsonb_array_elements(line->'components') part;

    INSERT INTO public.payment_history (user_id, subscription_id, amount, status, method, is_renewal, notes, merchant_payment_id)
    VALUES (p_payment.user_id, sub_id, coalesce((line->>'charged_amount')::numeric, (line->>'amount')::numeric),
      'approved', 'Binance Pay', false,
      jsonb_build_object('merchant_trade_no', p_payment.merchant_trade_no, 'source', 'binance_manual_delivery')::text,
      p_payment.id);
    queued := true;
  END LOOP;

  IF queued THEN
    BEGIN
      SELECT value INTO secret FROM public.app_settings WHERE key = 'push_trigger_secret';
      IF nullif(secret, '') IS NOT NULL THEN
        PERFORM net.http_post(
          url := 'https://qxmecegqnapcjlchjqld.supabase.co/functions/v1/send-admin-push',
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-trigger-secret', secret),
          body := jsonb_build_object('type', 'binance_manual_delivery', 'id', p_payment.id)
        );
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'No se pudo programar el aviso de entrega manual de Binance Pay %', p_payment.id;
    END;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.binance_manual_delivery_open(jsonb),
  private.queue_binance_manual_delivery(public.binance_payments) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.deliver_binance_profiles(p_payment_id uuid)
RETURNS text
LANGUAGE plpgsql SET search_path = public, extensions, pg_temp AS $$
DECLARE
  payment public.binance_payments%ROWTYPE;
  line jsonb;
  sub public.subscriptions%ROWTYPE;
  plan public.services%ROWTYPE;
  component record;
  slot public.provider_profiles%ROWTYPE;
  account public.provider_accounts%ROWTYPE;
  target_end timestamptz;
  charged_amount numeric;
  key text;
  pin text;
  renew boolean;
  days integer;
  component_count integer;
  recorded_components jsonb;
BEGIN
  SELECT * INTO STRICT payment FROM public.binance_payments WHERE id = p_payment_id FOR UPDATE;
  IF payment.status <> 'paid' THEN RETURN NULL; END IF;
  IF payment.delivery_status IN ('delivered', 'awaiting_credentials') THEN RETURN payment.delivery_status; END IF;
  IF payment.delivery_lines IS NULL THEN RETURN 'manual'; END IF;

  PERFORM private.queue_binance_manual_delivery(payment);

  -- Roll back automatic allocations together on a shortage, keeping the paid manual orders.
  BEGIN
    FOR line IN SELECT value FROM jsonb_array_elements(payment.delivery_lines)
      WHERE value->>'manual_delivery' IS DISTINCT FROM 'true' ORDER BY value->>'subscription_id'
    LOOP
      renew := (line->>'renewal')::boolean;
      days := (line->>'days')::integer;
      charged_amount := coalesce((line->>'charged_amount')::numeric, (line->>'amount')::numeric);
      IF renew THEN
        SELECT * INTO STRICT sub FROM public.subscriptions
          WHERE id = (line->>'subscription_id')::uuid AND user_id = payment.user_id FOR UPDATE;
        IF sub.next_renewal IS DISTINCT FROM (line->>'base_expiry')::timestamptz
          OR sub.status NOT IN ('active', 'expired', 'renewal_requested') THEN
          RAISE EXCEPTION 'El estado de la suscripción cambió' USING ERRCODE = 'PZ002';
        END IF;
      END IF;
      SELECT * INTO STRICT plan FROM public.services WHERE id = (line->>'service_id')::uuid;
      IF NOT renew AND (NOT plan.automatic_delivery OR plan.manual_out_of_stock) THEN
        RAISE EXCEPTION 'Plan no disponible para entrega automática' USING ERRCODE = 'PZ002';
      END IF;
      target_end := (CASE WHEN renew THEN greatest(now(), sub.next_renewal) ELSE now() END)
        + make_interval(days => days);
      IF NOT renew THEN
        INSERT INTO public.subscriptions (id, user_id, owner_id, service_id, service_name, next_renewal,
          duration_days, purchase_days, status, custom_price)
        VALUES ((line->>'subscription_id')::uuid, payment.user_id, plan.owner_id, plan.id, plan.name, target_end,
          days, CASE WHEN (line->>'base_days')::integer <> days THEN days END, 'pending_approval', (line->>'amount')::numeric)
        RETURNING * INTO sub;
        IF plan.category = 'Combos' THEN
          INSERT INTO public.combo_subscription_items (subscription_id, service_id, service_name, sort_order, status)
          SELECT sub.id, (part->>0)::uuid, part->>1, (part->>2)::integer, 'pending_approval'
          FROM jsonb_array_elements(line->'components') part;
        END IF;
      END IF;
      IF renew AND plan.category = 'Combos' THEN
        SELECT coalesce(jsonb_agg(jsonb_build_array(ci.id, ci.service_id, ci.service_name) ORDER BY ci.id), '[]'::jsonb)
          INTO recorded_components FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id;
        IF recorded_components IS DISTINCT FROM line->'components' THEN
          RAISE EXCEPTION 'Cambió la composición del combo' USING ERRCODE = 'PZ002';
        END IF;
      END IF;
      component_count := 0;
      FOR component IN
        SELECT ci.id, ci.service_name, ci.provider_account_id,
          nullif(ci.credential_email, '') IS NOT NULL AND nullif(ci.credential_password, '') IS NOT NULL AS has_credentials
        FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id AND plan.category = 'Combos'
        UNION ALL
        SELECT NULL::uuid, plan.name, sub.provider_account_id,
          nullif(sub.credential_email, '') IS NOT NULL AND nullif(sub.credential_password, '') IS NOT NULL
        WHERE plan.category <> 'Combos'
        ORDER BY 2, 1
      LOOP
        component_count := component_count + 1;
        key := lower(btrim(component.service_name));
        -- Keep a SQL-backed slot or a legacy assignment on a live renewal.
        IF renew AND sub.next_renewal > now() AND component.provider_account_id IS NOT NULL THEN
          PERFORM 1 FROM public.provider_accounts pa WHERE pa.id = component.provider_account_id AND pa.is_active
            AND (pa.expiry_date IS NULL OR pa.expiry_date >= target_end::date) FOR UPDATE;
          IF NOT FOUND THEN RAISE EXCEPTION 'La vigencia de la cuenta es insuficiente' USING ERRCODE = 'PZ001'; END IF;
          CONTINUE;
        END IF;

        -- Manually provisioned access can be renewed without taking a stock profile.
        IF renew AND component.provider_account_id IS NULL AND (component.has_credentials OR (
          NOT plan.automatic_delivery AND NOT EXISTS (
            SELECT 1 FROM public.automatic_delivery_costs c WHERE c.subscription_id = sub.id
              AND CASE WHEN component.id IS NULL THEN c.components <> '[]'::jsonb
                ELSE c.components @> jsonb_build_array(jsonb_build_object('service_name', component.service_name)) END
          )
        )) THEN
          UPDATE public.combo_subscription_items SET status = 'active'
          WHERE id = component.id AND status = 'expired';
          CONTINUE;
        END IF;

        -- Released assignments have no claim on the old slot.
        UPDATE public.provider_profiles pp SET subscription_id = NULL, combo_item_id = NULL
          WHERE pp.subscription_id = sub.id AND pp.combo_item_id IS NOT DISTINCT FROM component.id;
        IF renew AND sub.next_renewal <= now() THEN
          IF component.id IS NULL THEN
            UPDATE public.subscriptions SET provider_account_id = NULL WHERE id = sub.id;
          ELSE
            UPDATE public.combo_subscription_items SET provider_account_id = NULL WHERE id = component.id;
          END IF;
        END IF;
        SELECT pp.* INTO slot
          FROM private.automatic_profile_stock() stock
          JOIN public.provider_profiles pp ON pp.id = stock.profile_id
          JOIN public.provider_accounts pa ON pa.id = stock.account_id
          WHERE stock.service_key = key AND (pa.expiry_date IS NULL OR pa.expiry_date >= target_end::date)
          ORDER BY pa.expiry_date NULLS LAST, pa.id, pp.slot
          FOR UPDATE OF pa, pp SKIP LOCKED LIMIT 1;
        IF NOT FOUND THEN RAISE EXCEPTION 'Sin perfiles disponibles' USING ERRCODE = 'PZ001'; END IF;
        -- Refresh capacity after taking the account lock.
        IF NOT EXISTS (SELECT 1 FROM private.automatic_profile_stock() stock WHERE stock.profile_id = slot.id)
          THEN RAISE EXCEPTION 'Sin perfiles disponibles' USING ERRCODE = 'PZ001'; END IF;
        SELECT * INTO STRICT account FROM public.provider_accounts WHERE id = slot.provider_account_id;
        pin := CASE WHEN slot.encrypted_pin IS NOT NULL
          THEN public._try_decrypt_legacy(slot.encrypted_pin, private.enc_key()) END;
        UPDATE public.provider_profiles SET subscription_id = sub.id, combo_item_id = component.id WHERE id = slot.id;
        IF component.id IS NULL THEN
          UPDATE public.subscriptions SET provider_account_id = account.id, profile_name = slot.name,
            profile_pin = pin, credential_email = account.credential_email, credential_password = account.credential_password
          WHERE id = sub.id;
        ELSE
          UPDATE public.combo_subscription_items SET provider_account_id = account.id, profile_name = slot.name,
            profile_pin = pin, credential_email = account.credential_email, credential_password = account.credential_password,
            status = 'active'
          WHERE id = component.id;
        END IF;
      END LOOP;
      IF component_count = 0 THEN RAISE EXCEPTION 'Combo incompleto' USING ERRCODE = 'PZ002'; END IF;

      UPDATE public.subscriptions SET status = 'active', next_renewal = target_end,
        last_renewal = CASE WHEN renew THEN now() ELSE last_renewal END, renewal_requested_at = NULL
      WHERE id = sub.id;
      PERFORM private.snapshot_automatic_delivery_cost(payment.id, sub.id, charged_amount);
      INSERT INTO public.payment_history (user_id, subscription_id, amount, status, method, is_renewal, notes, renewal_days, renewal_service_id, merchant_payment_id)
      VALUES (payment.user_id, sub.id, charged_amount, 'approved', 'Binance Pay', renew,
        jsonb_build_object('merchant_trade_no', payment.merchant_trade_no, 'source', 'automatic_delivery')::text,
        CASE WHEN renew THEN days END, (line->>'renewal_service_id')::uuid, payment.id);
    END LOOP;
    UPDATE public.binance_payments SET delivery_status = CASE
      WHEN private.binance_manual_delivery_open(payment.delivery_lines) THEN 'awaiting_credentials'
      ELSE 'delivered' END
    WHERE id = payment.id RETURNING delivery_status INTO payment.delivery_status;
    RETURN payment.delivery_status;
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN
    UPDATE public.binance_payments SET delivery_status = 'pending' WHERE id = payment.id;
    RETURN 'pending';
  WHEN SQLSTATE 'PZ002' THEN
    UPDATE public.binance_payments SET delivery_status = 'manual' WHERE id = payment.id;
    RETURN 'manual';
  END;
END;
$$;

CREATE OR REPLACE FUNCTION private.track_binance_manual_subscription_delivery()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  payment_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT coalesce(public.has_role(auth.uid(), 'admin'), false) THEN RETURN NEW; END IF;

  SELECT ph.merchant_payment_id INTO payment_id
  FROM public.payment_history ph JOIN public.binance_payments p ON p.id = ph.merchant_payment_id
  WHERE ph.subscription_id = NEW.id AND ph.status = 'approved' AND p.status = 'paid'
    AND p.delivery_lines @> jsonb_build_array(jsonb_build_object('subscription_id', NEW.id, 'manual_delivery', true))
  LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;

  IF TG_WHEN = 'BEFORE' THEN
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

REVOKE EXECUTE ON FUNCTION private.track_binance_manual_subscription_delivery() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS binance_manual_subscription_start ON public.subscriptions;
CREATE TRIGGER binance_manual_subscription_start BEFORE UPDATE OF status ON public.subscriptions
FOR EACH ROW WHEN (OLD.status = 'procesando_credenciales' AND NEW.status IN ('active', 'confirmed'))
EXECUTE FUNCTION private.track_binance_manual_subscription_delivery();

DROP TRIGGER IF EXISTS binance_manual_subscription_delivered ON public.subscriptions;
CREATE TRIGGER binance_manual_subscription_delivered AFTER UPDATE OF status ON public.subscriptions
FOR EACH ROW WHEN (OLD.status = 'procesando_credenciales' AND NEW.status IN ('active', 'confirmed'))
EXECUTE FUNCTION private.track_binance_manual_subscription_delivery();

CREATE OR REPLACE FUNCTION public.admin_fulfill_binance_manual_subscription(p_subscription_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(), 'admin'), false) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.payment_history ph JOIN public.binance_payments p ON p.id = ph.merchant_payment_id
    WHERE ph.subscription_id = p_subscription_id AND ph.status = 'approved' AND p.status = 'paid'
      AND p.delivery_lines @> jsonb_build_array(jsonb_build_object('subscription_id', p_subscription_id, 'manual_delivery', true))
  ) THEN RETURN false; END IF;

  UPDATE public.subscriptions SET status = 'active'
  WHERE id = p_subscription_id AND status = 'procesando_credenciales';
  IF NOT EXISTS (SELECT 1 FROM public.subscriptions
    WHERE id = p_subscription_id AND status IN ('active', 'confirmed')) THEN
    RAISE EXCEPTION 'La suscripción ya no está en espera de credenciales';
  END IF;
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_fulfill_binance_manual_subscription(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_fulfill_binance_manual_subscription(uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.my_recent_binance_transfer_deliveries();
CREATE FUNCTION public.my_recent_binance_transfer_deliveries()
RETURNS TABLE(payment_id uuid, is_renewal boolean, delivery_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id,
    NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p.delivery_lines) line WHERE line->>'renewal' IS DISTINCT FROM 'true'),
    p.delivery_status
  FROM public.binance_payments p
  WHERE p.user_id = auth.uid() AND p.payment_channel = 'transfer'
    AND p.status = 'paid' AND p.delivery_status IN ('delivered', 'awaiting_credentials')
    AND p.paid_at >= now() - interval '7 days'
  ORDER BY p.paid_at DESC, p.id
  LIMIT 10;
$$;
REVOKE EXECUTE ON FUNCTION public.my_recent_binance_transfer_deliveries() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_recent_binance_transfer_deliveries() TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
