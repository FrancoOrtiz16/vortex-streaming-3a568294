ALTER TABLE public.binance_payments
  ADD COLUMN transfer_discount_percentage numeric NOT NULL DEFAULT 0 CHECK (transfer_discount_percentage BETWEEN 0 AND 100),
  ADD COLUMN transfer_discount_amount numeric NOT NULL DEFAULT 0 CHECK (transfer_discount_amount >= 0),
  ADD COLUMN transfer_discount_source text NOT NULL DEFAULT 'binance' CHECK (transfer_discount_source IN ('binance', 'quantity'));

INSERT INTO public.app_settings (key, value)
VALUES ('binance_pay_discount_percentage', '0')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.reserve_read_only_binance_checkout(p_id uuid, p_lines jsonb, p_total numeric, p_pay_id text, p_buyer uuid)
 RETURNS binance_payments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  original_subject text := current_setting('request.jwt.claim.sub', true);
  payment public.binance_payments%ROWTYPE;
  verification_fee constant numeric := 0.01;
  discount_percentage numeric := 0;
  quantity_discount numeric;
  discount_source text := 'binance';
  discount_amount numeric;
  payable numeric;
  quoted_lines jsonb;
BEGIN
  IF p_buyer IS NULL OR coalesce(p_pay_id, '') !~ '^[0-9]{5,20}$' THEN
    RAISE EXCEPTION 'Destinatario de Binance Pay inválido';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('binance transfer reconciliation', 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('merchant checkout:' || p_buyer, 0));
  SELECT * INTO payment FROM public.binance_payments WHERE id = p_id AND user_id = p_buyer;
  IF FOUND THEN
    IF payment.payment_channel <> 'transfer' OR payment.recipient_pay_id IS DISTINCT FROM p_pay_id THEN
      RAISE EXCEPTION 'La orden ya tiene otro método de pago';
    END IF;
    RETURN payment;
  END IF;
  PERFORM set_config('request.jwt.claim.sub', p_buyer::text, true);
  SELECT * INTO payment FROM public.prepare_binance_checkout(p_id, p_lines, p_total);
  PERFORM set_config('request.jwt.claim.sub', coalesce(original_subject, ''), true);
  SELECT coalesce((
    SELECT CASE WHEN btrim(value) ~ '^[0-9]{1,3}([.][0-9]{1,2})?$'
      THEN CASE WHEN btrim(value)::numeric <= 100 THEN btrim(value)::numeric END
    END FROM public.app_settings WHERE key = 'binance_pay_discount_percentage'
  ), 0) INTO discount_percentage;
  -- Use the same automatic quantity settings as the cart. Apply the better rate once.
  SELECT coalesce((
    SELECT CASE WHEN btrim(value) ~ '^[0-9]{1,3}([.][0-9]{1,2})?$'
      THEN CASE WHEN btrim(value)::numeric <= 100 THEN btrim(value)::numeric END
    END FROM public.app_settings WHERE key = 'discount_percentage'
  ), 10) INTO quantity_discount;
  IF quantity_discount > discount_percentage
    AND coalesce((SELECT lower(btrim(value)) FROM public.app_settings WHERE key = 'discount_active'), 'true') = 'true'
    AND (NOT public.has_role(p_buyer, 'reseller') OR
      coalesce((SELECT lower(btrim(value)) FROM public.app_settings WHERE key = 'discount_enabled'), 'true') = 'true')
    AND jsonb_array_length(payment.delivery_lines) >= coalesce((
      SELECT CASE WHEN btrim(value) ~ '^[0-9]{1,16}$' THEN nullif(btrim(value)::numeric, 0) END
      FROM public.app_settings WHERE key = 'discount_min_items'
    ), 2) THEN
    discount_percentage := quantity_discount;
    discount_source := 'quantity';
  END IF;
  discount_amount := round(payment.amount * discount_percentage / 100, 2);
  payable := payment.amount - discount_amount + verification_fee;

  -- Allocate cents across lines while retaining the original catalog quote.
  SELECT jsonb_agg(line || jsonb_build_object('charged_amount', base
    - (round(running_base * discount_percentage / 100, 2)
      - round((running_base - base) * discount_percentage / 100, 2))) ORDER BY position)
  INTO quoted_lines
  FROM (
    SELECT line, position, (line->>'amount')::numeric AS base,
      sum((line->>'amount')::numeric) OVER (ORDER BY position) AS running_base
    FROM jsonb_array_elements(payment.delivery_lines) WITH ORDINALITY AS lines(line, position)
  ) AS quote;

  UPDATE public.binance_payments SET payment_channel = 'transfer', recipient_pay_id = p_pay_id,
    amount = payable, delivery_lines = quoted_lines,
    transfer_discount_percentage = discount_percentage, transfer_discount_amount = discount_amount,
    transfer_discount_source = discount_source,
    transfer_expires_at = created_at + interval '5 minutes', transfer_state = 'pending',
    read_only_reference_required = EXISTS (
      SELECT 1 FROM public.binance_payments other
      WHERE other.id <> payment.id AND other.payment_channel = 'transfer'
        AND other.status = 'pending' AND other.recipient_pay_id = p_pay_id
        AND other.amount = payable AND other.currency = 'USDT'
        AND other.transfer_expires_at >= payment.created_at
        AND other.created_at <= payment.created_at + interval '5 minutes'
    )
    WHERE id = payment.id RETURNING * INTO payment;
  RETURN payment;
END;
$function$;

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
  IF payment.delivery_status = 'delivered' THEN RETURN payment.delivery_status; END IF;
  IF payment.delivery_lines IS NULL THEN RETURN 'manual'; END IF;

  -- Savepoint. A shortage unwinds every allocation, including earlier
  -- components, while retaining the confirmed payment in the outer transaction.
  BEGIN
    FOR line IN SELECT value FROM jsonb_array_elements(payment.delivery_lines) ORDER BY value->>'subscription_id'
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

CREATE OR REPLACE FUNCTION public.validate_payment_amount()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _expected numeric;
  _svc_id uuid;
  _custom numeric;
  _rp record;
  _go record;
  _base numeric;
  _discount numeric;
  _rate numeric;
  _method text;
  _cur record;
  _variant uuid;
  _base_days int;
  _price_days int;
  _is_plan_choice boolean := false;
  _purchase_days int;
BEGIN
  IF NEW.merchant_payment_id IS NOT NULL THEN
    IF (auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'))
      OR NEW.status <> 'approved' OR NOT EXISTS (
        SELECT 1 FROM public.binance_payments payment
        CROSS JOIN LATERAL jsonb_array_elements(payment.delivery_lines) line
        WHERE payment.id = NEW.merchant_payment_id AND payment.status = 'paid'
          AND payment.user_id = NEW.user_id
          AND (line->>'subscription_id')::uuid = NEW.subscription_id
          AND coalesce((line->>'charged_amount')::numeric, (line->>'amount')::numeric) = NEW.amount
          AND (line->>'renewal')::boolean IS NOT DISTINCT FROM NEW.is_renewal
      ) THEN RAISE EXCEPTION 'La fila no corresponde a un pago verificado'; END IF;
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
    RAISE EXCEPTION 'Monto de pago inválido';
  END IF;

  IF NEW.gaming_order_id IS NOT NULL THEN
    SELECT user_id, gaming_product_id, quantity, discount_percentage
      INTO _go
    FROM public.gaming_topup_orders
    WHERE id = NEW.gaming_order_id;

    IF NOT FOUND OR _go.gaming_product_id IS NULL THEN
      RAISE EXCEPTION 'Pedido de recarga inexistente o sin producto de catálogo';
    END IF;

    IF _go.user_id IS DISTINCT FROM NEW.user_id THEN
      RAISE EXCEPTION 'El pago no corresponde a un pedido propio';
    END IF;

    SELECT price INTO _base
    FROM public.gaming_products
    WHERE id = _go.gaming_product_id AND is_available = true;

    IF _base IS NULL OR _base <= 0 THEN
      RAISE EXCEPTION 'Producto de recarga inexistente o no disponible';
    END IF;

    _expected := _base;

    IF public.has_role(NEW.user_id, 'reseller') THEN
      SELECT custom_price, discount_percent INTO _rp
      FROM public.gaming_reseller_prices
      WHERE reseller_id = NEW.user_id
        AND gaming_product_id = _go.gaming_product_id
      LIMIT 1;

      IF NOT FOUND OR (_rp.custom_price IS NULL AND _rp.discount_percent IS NULL) THEN
        SELECT custom_price, discount_percent INTO _rp
        FROM public.gaming_reseller_price_defaults
        WHERE gaming_product_id = _go.gaming_product_id
        LIMIT 1;
      END IF;

      IF FOUND THEN
        IF _rp.custom_price IS NOT NULL THEN
          _expected := _rp.custom_price;
        ELSIF _rp.discount_percent IS NOT NULL THEN
          _expected := _base * (1 - LEAST(GREATEST(_rp.discount_percent, 0), 100) / 100.0);
        END IF;
      END IF;
    ELSE
      _discount := LEAST(GREATEST(COALESCE(_go.discount_percentage, 0), 0), 5);
      _expected := _base * (1 - _discount / 100.0);
    END IF;

    _expected := round((_expected * GREATEST(COALESCE(_go.quantity, 1), 1))::numeric, 2);
    _method := lower(translate(COALESCE(NEW.method, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));

    IF _method LIKE '%pago movil%'
       OR _method LIKE '%pagomovil%'
       OR _method LIKE '%transferencia%' THEN
      SELECT CASE WHEN value ~ '^[0-9]+([.][0-9]+)?$' THEN value::numeric END
        INTO _rate
      FROM public.app_settings
      WHERE key = 'usd_ves_rate';

      IF _rate IS NULL OR _rate <= 0 THEN
        RAISE EXCEPTION 'No se pudo verificar la tasa de cambio del pago';
      END IF;
      _expected := round((_expected * _rate)::numeric, 2);
    END IF;

    IF NEW.amount < (_expected * 0.95) - 0.01
       OR NEW.amount > (_expected * 1.05) + 0.01 THEN
      RAISE EXCEPTION 'El monto del pago no coincide con el precio autorizado';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.subscription_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT s.service_id, s.custom_price, s.purchase_days INTO _svc_id, _custom, _purchase_days
  FROM public.subscriptions s
  WHERE s.id = NEW.subscription_id;

  -- NUEVO (compra): suscripción comprada por un tiempo distinto del plan
  -- (purchase_days). Su custom_price es el precio de ESE tiempo, ya
  -- validado por enforce_subscription_price_on_insert: el pago de la
  -- compra se valida contra él, y una renovación (con el plan o con otro
  -- tiempo) no lo usa.
  IF _purchase_days IS NOT NULL THEN
    IF NOT COALESCE(NEW.is_renewal, false) AND NEW.renewal_days IS NULL THEN
      IF _custom IS NOT NULL AND _custom > 0 AND NEW.amount < (_custom * 0.95) - 0.01 THEN
        RAISE EXCEPTION 'El monto del pago no coincide con el precio del catálogo';
      END IF;
      RETURN NEW;
    END IF;
    _custom := NULL;
  END IF;

  -- Tiempo de renovación elegido en el carrito (renewal_days). El monto se
  -- valida contra ese tiempo: si el catálogo ya tiene un servicio con ese
  -- plan_type para el mismo producto (renewal_plan_variant), SU precio
  -- vigente; solo si no existe, proporcional al plan de la suscripción.
  -- Misma regla que src/lib/renewalPlanOptions.ts.
  IF NEW.renewal_service_id IS NOT NULL AND NEW.renewal_days IS NULL THEN
    RAISE EXCEPTION 'Falta el tiempo de renovación';
  END IF;

  IF NEW.renewal_days IS NOT NULL THEN
    IF NOT COALESCE(NEW.is_renewal, false) THEN
      RAISE EXCEPTION 'El tiempo de renovación solo aplica a renovaciones';
    END IF;
    IF _svc_id IS NULL THEN
      RAISE EXCEPTION 'Esta suscripción no tiene un plan del catálogo para calcular el tiempo de renovación';
    END IF;

    SELECT group_name, account_type, tier_name, plan_type, duration_days INTO _cur
    FROM public.services WHERE id = _svc_id;
    _base_days := public.plan_type_days(_cur.plan_type, _cur.duration_days);
    IF _base_days IS NULL OR _base_days <= 0 THEN
      RAISE EXCEPTION 'El plan de la suscripción no tiene una duración reconocida';
    END IF;

    IF NEW.renewal_days NOT IN (15, 30, 90, 180, 365, 540) AND NEW.renewal_days <> _base_days THEN
      RAISE EXCEPTION 'Tiempo de renovación inválido';
    END IF;

    _price_days := _base_days;

    IF NEW.renewal_days <> _base_days THEN
      IF NEW.renewal_service_id IS NOT NULL AND NEW.renewal_service_id IS DISTINCT FROM _svc_id THEN
        -- La variante elegida tiene que ser del MISMO producto y de ese
        -- tiempo — si no, se podría pagar otro servicio más barato y sumar
        -- sus días.
        IF NOT public.is_renewal_plan_variant(_svc_id, NEW.renewal_service_id, NEW.renewal_days) THEN
          RAISE EXCEPTION 'El tiempo de renovación elegido no corresponde a este servicio';
        END IF;
        _variant := NEW.renewal_service_id;
      ELSE
        -- NUEVO: aunque el pago no indique variante, si el catálogo tiene
        -- ese tiempo se valida contra su precio: nunca proporcional cuando
        -- el precio ya está configurado.
        _variant := public.renewal_plan_variant(_svc_id, NEW.renewal_days);
      END IF;

      IF _variant IS NOT NULL THEN
        _svc_id := _variant;
        _price_days := NEW.renewal_days;
      END IF;
    END IF;

    _is_plan_choice := true;
  END IF;

  IF _svc_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT sv.price INTO _expected FROM public.services sv WHERE sv.id = _svc_id;
  IF _expected IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT custom_price, discount_percent INTO _rp
  FROM public.reseller_prices
  WHERE reseller_id = NEW.user_id AND service_id = _svc_id
  LIMIT 1;

  IF NOT _is_plan_choice THEN
    -- Renovación con el plan de la suscripción / compra: igual que antes.
    IF FOUND THEN
      IF _rp.custom_price IS NOT NULL THEN
        _expected := _rp.custom_price;
      ELSIF _rp.discount_percent IS NOT NULL THEN
        _expected := _expected * (1 - _rp.discount_percent / 100.0);
      END IF;
    ELSIF _custom IS NOT NULL AND _custom > 0 THEN
      _expected := _custom;
    END IF;
  ELSE
    -- NUEVO: tiempo elegido. Precio de este usuario para el servicio de
    -- referencia: si el reseller no tiene fila propia, rige el default de
    -- reseller (misma regla que el carrito, resolveResellerUnitPrice). El
    -- custom_price congelado de la suscripción no aplica. LEAST: durante
    -- una promoción, services.price ya es el precio promo y el reseller
    -- nunca paga más que eso.
    IF (NOT FOUND OR (_rp.custom_price IS NULL AND _rp.discount_percent IS NULL))
       AND public.has_role(NEW.user_id, 'reseller') THEN
      SELECT custom_price, discount_percent INTO _rp
      FROM public.reseller_price_defaults
      WHERE service_id = _svc_id
      LIMIT 1;
    END IF;

    IF FOUND THEN
      IF _rp.custom_price IS NOT NULL THEN
        _expected := LEAST(_expected, _rp.custom_price);
      ELSIF _rp.discount_percent IS NOT NULL THEN
        _expected := _expected * (1 - _rp.discount_percent / 100.0);
      END IF;
    END IF;

    -- Proporcional a los días elegidos (sin efecto si es la variante exacta).
    IF _price_days <> NEW.renewal_days THEN
      _expected := round(_expected / _price_days * NEW.renewal_days, 2);
    END IF;
  END IF;

  IF NEW.amount < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El monto del pago no coincide con el precio del catálogo';
  END IF;

  RETURN NEW;
END;
$function$;

NOTIFY pgrst, 'reload schema';
