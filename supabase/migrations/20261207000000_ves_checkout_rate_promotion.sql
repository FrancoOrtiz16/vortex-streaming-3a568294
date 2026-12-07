BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE public.ves_checkout_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  regular_rate numeric NOT NULL CHECK (regular_rate > 0),
  purchase_rate numeric NOT NULL CHECK (purchase_rate > 0 AND purchase_rate <= regular_rate),
  expires_at timestamptz NOT NULL
);
ALTER TABLE public.ves_checkout_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ves_checkout_quotes FROM PUBLIC, anon, authenticated;
CREATE TRIGGER archive_ves_checkout_quotes AFTER DELETE ON public.ves_checkout_quotes
FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS ves_checkout_quote_id uuid REFERENCES public.ves_checkout_quotes(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS orders_ves_checkout_quote_idx ON public.orders(ves_checkout_quote_id)
  WHERE ves_checkout_quote_id IS NOT NULL;
ALTER TABLE public.payment_history ADD COLUMN IF NOT EXISTS ves_checkout_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL;

CREATE FUNCTION private.ves_checkout_regular_rate()
RETURNS numeric LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN btrim(value) ~ '^[0-9]+([.][0-9]+)?$' THEN nullif(btrim(value)::numeric, 0) END
  FROM public.app_settings WHERE key = 'usd_ves_rate';
$$;

CREATE FUNCTION public.admin_set_ves_rate_promotion(p_rate numeric, p_ends_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE regular numeric := private.ves_checkout_regular_rate();
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF p_rate IS NOT NULL AND (regular IS NULL OR p_rate <= 0 OR p_rate >= regular
    OR p_ends_at IS NULL OR NOT isfinite(p_ends_at) OR p_ends_at <= now()) THEN
    RAISE EXCEPTION 'Escribe una tasa inferior a la habitual y una fecha de fin futura';
  END IF;
  INSERT INTO public.app_settings(key, value, updated_at)
  VALUES ('usd_ves_rate_promotion', CASE WHEN p_rate IS NULL THEN 'null' ELSE
    jsonb_build_object('rate', p_rate, 'ends_at', p_ends_at)::text END, now())
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;
END;
$$;

CREATE FUNCTION public.get_ves_checkout_rates()
RETURNS TABLE(regular_rate numeric, purchase_rate numeric, promotion_ends_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH rates AS (
    SELECT private.ves_checkout_regular_rate() AS regular,
      (SELECT value::jsonb FROM public.app_settings WHERE key = 'usd_ves_rate_promotion') AS promotion
  )
  SELECT regular, CASE WHEN (promotion->>'rate')::numeric < regular AND (promotion->>'ends_at')::timestamptz > now()
    THEN (promotion->>'rate')::numeric ELSE regular END,
    CASE WHEN (promotion->>'rate')::numeric < regular AND (promotion->>'ends_at')::timestamptz > now()
    THEN (promotion->>'ends_at')::timestamptz END
  FROM rates;
$$;

CREATE FUNCTION public.create_ves_checkout_quote()
RETURNS TABLE(id uuid, regular_rate numeric, purchase_rate numeric, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE buyer uuid := auth.uid();
BEGIN
  IF buyer IS NULL THEN RAISE EXCEPTION 'Inicia sesión para cotizar el pago' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  INSERT INTO public.ves_checkout_quotes AS q(user_id, regular_rate, purchase_rate, expires_at)
  SELECT buyer, rates.regular_rate, rates.purchase_rate, now() + interval '30 minutes'
  FROM public.get_ves_checkout_rates() rates WHERE rates.regular_rate > 0
  RETURNING q.id, q.regular_rate, q.purchase_rate, q.expires_at;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se pudo consultar la tasa vigente'; END IF;
END;
$$;

CREATE FUNCTION private.bind_ves_checkout_quote()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.ves_checkout_quote_id IS NOT NULL AND NEW.ves_checkout_quote_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.ves_checkout_quotes WHERE id = OLD.ves_checkout_quote_id) THEN
      RETURN NEW;
    END IF;
    IF NEW.ves_checkout_quote_id IS DISTINCT FROM OLD.ves_checkout_quote_id THEN
      RAISE EXCEPTION 'La cotización del pedido ya está registrada';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.ves_checkout_quote_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.ves_checkout_quotes q WHERE q.id = NEW.ves_checkout_quote_id
      AND q.user_id = NEW.user_id AND q.user_id = auth.uid() AND q.expires_at > now()
  ) THEN RAISE EXCEPTION 'La cotización del pago venció o no corresponde a este pedido'; END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION private.apply_ves_checkout_rate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  q public.ves_checkout_quotes%ROWTYPE;
  renewal boolean;
  rate numeric;
  method text;
  original_payment uuid;
BEGIN
  IF NEW.ves_checkout_order_id IS NULL THEN
    -- El aprobador del panel puede emitir un registro USD nuevo. Para una
    -- cotización se aprueba el comprobante original y se preserva el importe.
    IF NEW.status = 'approved' AND NEW.merchant_payment_id IS NULL AND NEW.subscription_id IS NOT NULL
      AND strpos(coalesce(NEW.notes, ''), '"source":"approvePayment"') > 0
      AND public.has_role(auth.uid(), 'admin'::public.app_role) THEN
      SELECT ph.id INTO original_payment FROM public.payment_history ph
      WHERE ph.subscription_id = NEW.subscription_id AND ph.user_id = NEW.user_id
        AND ph.status = 'pending_approval' AND ph.ves_checkout_order_id IS NOT NULL
        AND coalesce(ph.is_renewal, false) = coalesce(NEW.is_renewal, false)
      ORDER BY ph.created_at DESC, ph.id DESC LIMIT 1 FOR UPDATE;
      IF FOUND THEN
        UPDATE public.payment_history ph SET status = 'approved',
          notes = (ph.notes::jsonb || jsonb_build_object('source', 'approvePayment', 'approved_at', now()))::text
        WHERE ph.id = original_payment;
        RETURN NULL;
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  SELECT quote.* INTO q FROM public.orders o JOIN public.ves_checkout_quotes quote ON quote.id = o.ves_checkout_quote_id
  WHERE o.id = NEW.ves_checkout_order_id AND o.user_id = NEW.user_id AND quote.user_id = auth.uid();
  SELECT lower(translate(coalesce(nullif(pm.method_type, ''), pm.method_name),
    'ÁÉÍÓÚÜÑáéíóúüñ_-', 'AEIOUUNaeiouun  ')) INTO method
  FROM public.payment_methods pm WHERE pm.id::text = NEW.notes::jsonb->>'ves_method_id' AND pm.is_active;
  IF q.id IS NULL OR NEW.status <> 'pending_approval' OR nullif(btrim(NEW.receipt_url), '') IS NULL
    OR NEW.merchant_payment_id IS NOT NULL OR coalesce(method, '') !~ '(pago[[:space:]]*movil|transferencia)' THEN
    RAISE EXCEPTION 'El pago no corresponde a la cotización en bolívares';
  END IF;
  renewal := coalesce(NEW.is_renewal, false);
  IF NEW.subscription_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.id = NEW.subscription_id AND s.user_id = NEW.user_id) THEN
      RAISE EXCEPTION 'La suscripción no corresponde a este pago';
    END IF;
    renewal := renewal OR EXISTS (SELECT 1 FROM public.subscriptions s
      WHERE s.id = NEW.subscription_id AND s.renewal_requested_at IS NOT NULL)
      OR EXISTS (SELECT 1 FROM public.payment_history ph
        WHERE ph.subscription_id = NEW.subscription_id AND ph.status = 'approved');
  END IF;
  IF renewal IS DISTINCT FROM coalesce(NEW.is_renewal, false) THEN
    RAISE EXCEPTION 'La renovación debe usar la tasa habitual';
  END IF;
  rate := CASE WHEN renewal THEN q.regular_rate ELSE q.purchase_rate END;
  NEW.notes := (coalesce(NEW.notes::jsonb, '{}'::jsonb) || jsonb_build_object(
    'payment_currency', 'VES', 'exchange_rate', rate, 'regular_exchange_rate', q.regular_rate,
    'rate_promotion_applied', rate < q.regular_rate))::text;
  RETURN NEW;
END;
$$;

CREATE TRIGGER bind_ves_checkout_quote BEFORE INSERT OR UPDATE OF ves_checkout_quote_id ON public.orders
FOR EACH ROW EXECUTE FUNCTION private.bind_ves_checkout_quote();
CREATE TRIGGER aa_apply_ves_checkout_rate BEFORE INSERT ON public.payment_history
FOR EACH ROW EXECUTE FUNCTION private.apply_ves_checkout_rate();

REVOKE ALL ON FUNCTION private.ves_checkout_regular_rate(), private.bind_ves_checkout_quote(), private.apply_ves_checkout_rate()
FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_set_ves_rate_promotion(numeric, timestamptz), public.create_ves_checkout_quote() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_ves_rate_promotion(numeric, timestamptz), public.create_ves_checkout_quote() TO authenticated;
REVOKE ALL ON FUNCTION public.get_ves_checkout_rates() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_ves_checkout_rates() TO anon, authenticated;
CREATE POLICY read_ves_rate_promotion ON public.app_settings FOR SELECT TO anon, authenticated
USING (key = 'usd_ves_rate_promotion');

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
  _comparison_amount numeric := NEW.amount;
  _quantity_discount numeric := 0;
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

    IF NEW.ves_checkout_order_id IS NOT NULL OR _method LIKE '%pago movil%'
       OR _method LIKE '%pagomovil%'
       OR _method LIKE '%transferencia%' THEN
      IF NEW.ves_checkout_order_id IS NOT NULL THEN
        SELECT q.purchase_rate INTO _rate FROM public.orders o
        JOIN public.ves_checkout_quotes q ON q.id = o.ves_checkout_quote_id
        WHERE o.id = NEW.ves_checkout_order_id AND o.user_id = NEW.user_id;
      ELSE
        _rate := private.ves_checkout_regular_rate();
      END IF;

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

  IF NEW.ves_checkout_order_id IS NOT NULL THEN
    SELECT CASE WHEN coalesce(NEW.is_renewal, false) THEN q.regular_rate ELSE q.purchase_rate END
      INTO STRICT _rate FROM public.orders o JOIN public.ves_checkout_quotes q ON q.id = o.ves_checkout_quote_id
      WHERE o.id = NEW.ves_checkout_order_id AND o.user_id = NEW.user_id;
    _comparison_amount := NEW.amount / _rate;
    -- Permit the existing quantity discount for an eligible checkout. The
    -- order total, individual catalog prices, and rate are all server-side.
    SELECT CASE WHEN count_items >= settings.minimum_items
      AND settings.active AND (NOT public.has_role(NEW.user_id, 'reseller') OR settings.resellers)
      THEN settings.discount ELSE 0 END INTO _quantity_discount
    FROM public.orders o
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(coalesce((regexp_match(item, 'x([0-9]+)\s*$'))[1]::numeric, 1)), 0) AS count_items
      FROM unnest(string_to_array(o.product_name, ', ')) t(item)
    ) items
    CROSS JOIN (
      SELECT coalesce(max(value) FILTER (WHERE key = 'discount_active'), 'true')::boolean AS active,
        coalesce(max(value) FILTER (WHERE key = 'discount_enabled'), 'true')::boolean AS resellers,
        coalesce(max(value) FILTER (WHERE key = 'discount_min_items'), '2')::numeric AS minimum_items,
        least(greatest(coalesce(max(value) FILTER (WHERE key = 'discount_percentage'), '10')::numeric, 0), 100) / 100 AS discount
      FROM public.app_settings WHERE key IN ('discount_active', 'discount_enabled', 'discount_min_items', 'discount_percentage')
    ) settings
    WHERE o.id = NEW.ves_checkout_order_id;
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
      IF _custom IS NOT NULL AND _custom > 0 AND _comparison_amount < (_custom * (1 - _quantity_discount) * 0.95) - 0.01 THEN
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

  IF _comparison_amount < (_expected * (1 - _quantity_discount) * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El monto del pago no coincide con el precio del catálogo';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.streaming_payment_usd(p_amount numeric, p_notes text)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE metadata jsonb; currency text; rate numeric;
BEGIN
  BEGIN
    metadata := p_notes::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN metadata := NULL;
  END;
  currency := upper(coalesce(metadata->>'payment_currency', 'USD'));
  IF currency IN ('USD', 'USDT') THEN RETURN p_amount; END IF;
  IF currency = 'VES' AND coalesce(metadata->>'regular_exchange_rate', metadata->>'exchange_rate') ~ '^[0-9]+([.][0-9]+)?$' THEN
    rate := coalesce(metadata->>'regular_exchange_rate', metadata->>'exchange_rate')::numeric;
    RETURN round(p_amount / nullif(rate, 0), 2);
  END IF;
  RETURN NULL;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
