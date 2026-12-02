-- Keep the existing validation for receipts and validate merchant records
-- against the immutable paid checkout instead of today's catalog.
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
          AND (line->>'amount')::numeric = NEW.amount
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
