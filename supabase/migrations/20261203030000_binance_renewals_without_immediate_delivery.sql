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
  key text;
  pin text;
  renew boolean;
  days integer;
  component_count integer;
  recorded_components jsonb;
BEGIN
  SELECT * INTO STRICT payment FROM public.binance_payments WHERE id = p_payment_id FOR UPDATE;
  IF payment.status <> 'paid' THEN RETURN NULL; END IF;
  IF payment.delivery_status = 'delivered' THEN RETURN payment.delivery_status; END IF;
  IF payment.delivery_lines IS NULL THEN RETURN 'manual'; END IF;

  -- Savepoint. A shortage unwinds every allocation, including earlier
  -- components, while retaining the confirmed payment in the outer transaction.
  BEGIN
    FOR line IN SELECT value FROM jsonb_array_elements(payment.delivery_lines) ORDER BY value->>'subscription_id'
    LOOP
      renew := (line->>'renewal')::boolean;
      days := (line->>'days')::integer;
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
      PERFORM private.snapshot_automatic_delivery_cost(payment.id, sub.id, (line->>'amount')::numeric);
      INSERT INTO public.payment_history (user_id, subscription_id, amount, status, method, is_renewal, notes, renewal_days, renewal_service_id, merchant_payment_id)
      VALUES (payment.user_id, sub.id, (line->>'amount')::numeric, 'approved', 'Binance Pay', renew,
        jsonb_build_object('merchant_trade_no', payment.merchant_trade_no, 'source', 'automatic_delivery')::text,
        CASE WHEN renew THEN days END, (line->>'renewal_service_id')::uuid, payment.id);
    END LOOP;
    UPDATE public.binance_payments SET delivery_status = 'delivered' WHERE id = payment.id;
    RETURN 'delivered';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN
    UPDATE public.binance_payments SET delivery_status = 'pending' WHERE id = payment.id;
    RETURN 'pending';
  WHEN SQLSTATE 'PZ002' THEN
    UPDATE public.binance_payments SET delivery_status = 'manual' WHERE id = payment.id;
    RETURN 'manual';
  END;
END;
$$;

CREATE OR REPLACE FUNCTION public.prepare_binance_checkout(p_id uuid, p_lines jsonb, p_total numeric)
RETURNS public.binance_payments
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
      IF NOT plan.automatic_delivery OR plan.manual_out_of_stock OR plan.is_upcoming
        OR plan.requires_password OR plan.requires_email OR NOT plan.is_available THEN
        RAISE EXCEPTION 'Este plan requiere verificación manual';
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
    IF plan.category = 'Combos' THEN
      IF renewal_id IS NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.combo_items WHERE combo_service_id = plan.id)
          OR EXISTS (SELECT 1 FROM public.combo_items ci LEFT JOIN public.services part ON part.id = ci.included_service_id
            WHERE ci.combo_service_id = plan.id AND (part.id IS NULL OR part.requires_password OR part.requires_email
              OR part.manual_out_of_stock OR part.category = 'Combos'))
          THEN RAISE EXCEPTION 'El combo requiere entrega manual'; END IF;
        SELECT jsonb_agg(jsonb_build_array(part.id, part.name, ci.sort_order) ORDER BY ci.sort_order, ci.id)
          INTO components FROM public.combo_items ci JOIN public.services part ON part.id = ci.included_service_id
          WHERE ci.combo_service_id = plan.id;
      ELSE
        SELECT coalesce(jsonb_agg(jsonb_build_array(ci.id, ci.service_id, ci.service_name) ORDER BY ci.id), '[]'::jsonb)
          INTO components FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id;
      END IF;
    END IF;
    FOR unit IN 1..quantity
    LOOP
      prepared_sub_id := coalesce(renewal_id, gen_random_uuid());
      subscriptions := array_append(subscriptions, prepared_sub_id);
      lines := lines || jsonb_build_array(jsonb_build_object(
        'subscription_id', prepared_sub_id, 'service_id', plan.id, 'renewal', renewal_id IS NOT NULL, 'days', days,
        'base_expiry', CASE WHEN renewal_id IS NOT NULL THEN sub.next_renewal END,
        'base_days', base_days, 'amount', price, 'renewal_service_id', CASE WHEN renewal_id IS NOT NULL THEN price_variant END,
        'components', components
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

NOTIFY pgrst, 'reload schema';
