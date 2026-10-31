-- Compra nueva con tiempo a elección del cliente
--
-- El selector de tiempo que ya tenían las renovaciones (15 días, 1 mes, 3 y
-- 6 meses, 1 año, 18 meses; 20261004020000/20261004030000) ahora también
-- aparece en cada compra nueva de streaming del carrito
-- (PlanDurationSelector, src/lib/renewalPlanOptions.ts), solo con tiempos
-- MAYORES al plan: el cliente compra su plan con días por adelantado.
--   - La suscripción conserva su plan (service_id / plan_type) y solo dura
--     los días elegidos: purchase_days (y duration_days / next_renewal). La
--     próxima renovación ofrece el plan por defecto, como siempre.
--   - Precio: el de la variante del catálogo con ese tiempo para el mismo
--     producto (renewal_plan_variant) o, si no existe, proporcional al plan
--     (precio del plan / días del plan × días). La variante solo pone el
--     precio; no se compra.
--
-- 1. subscriptions.purchase_days: días elegidos, NULL = los del plan.
-- 2. enforce_subscription_price_on_insert(): con purchase_days, el precio
--    legítimo es el de la variante del catálogo con ese tiempo
--    (renewal_plan_variant) o, si no existe, proporcional al plan. Fuerza
--    duration_days = purchase_days. Partes marcadas "NUEVO"; el resto es la
--    versión de 20260927000000_service_price_promotions.sql.
-- 3. validate_order_total(): la línea "Plan (3 Meses)" de una compra con
--    más tiempo lleva el nombre del plan. Si no hay un servicio con ese
--    nombre y ese tiempo, antes se salteaba (no sumaba al total esperado);
--    ahora usa la variante del catálogo con ese tiempo (aunque tenga otro
--    nombre) o escala el plan igual que una renovación. Partes marcadas
--    "NUEVO (compra)"; el resto es la versión de 20261004020000.
-- 4. validate_payment_amount(): el pago de una compra con purchase_days se
--    valida contra su custom_price (ya validado por el trigger del punto 2)
--    y una renovación con el plan de esa suscripción ya no usa ese
--    custom_price (era de otro tiempo). Partes marcadas "NUEVO (compra)";
--    el resto es la versión de 20261004030000.
--
-- ANTES DE CORRERLO: confirmar que las tres funciones en producción son las
-- de esos archivos (select pg_get_functiondef(oid) from pg_proc where
-- proname in ('enforce_subscription_price_on_insert',
-- 'validate_order_total', 'validate_payment_amount')). Este archivo las
-- reemplaza enteras. Requiere 20261004020000 y 20261004030000 (plan_type_days,
-- renewal_plan_variant).
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS purchase_days integer CHECK (purchase_days IS NULL OR (purchase_days > 0 AND purchase_days <= 540));

COMMENT ON COLUMN public.subscriptions.purchase_days IS
  'Compras nuevas: días que eligió el cliente en el carrito cuando no son los del plan del servicio (precio de la variante del catálogo o proporcional al plan). NULL = los días del plan.';

GRANT SELECT (purchase_days), INSERT (purchase_days) ON public.subscriptions TO authenticated;

CREATE OR REPLACE FUNCTION public.enforce_subscription_price_on_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _catalog numeric;
  _promo_regular numeric;
  _reseller_base numeric;
  _legit numeric;
  _rp record;
  _disc numeric := 0;
  _is_reseller boolean;
  _pending numeric;
  _accum_cap numeric;
  _bundle_pct numeric := 0;
  _price_svc uuid;
  _base_days int;
  _price_days int;
  _variant uuid;
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.service_id IS NULL THEN
    NEW.custom_price := NULL;
    NEW.discount_percentage := NULL;
    NEW.reseller_sale_price := NULL;
    RETURN NEW;
  END IF;

  -- NUEVO: tiempo elegido en el carrito para una compra nueva
  -- (purchase_days). Precio: el del servicio del catálogo con ese tiempo
  -- para el mismo producto (renewal_plan_variant) o, si no existe,
  -- proporcional al plan. Misma regla que validate_payment_amount para las
  -- renovaciones y que src/lib/renewalPlanOptions.ts.
  _price_svc := NEW.service_id;
  IF NEW.purchase_days IS NOT NULL THEN
    SELECT public.plan_type_days(sv.plan_type, sv.duration_days) INTO _base_days
    FROM public.services sv WHERE sv.id = NEW.service_id;
    IF _base_days IS NULL OR _base_days <= 0 THEN
      RAISE EXCEPTION 'El plan del servicio no tiene una duración reconocida';
    END IF;

    IF NEW.purchase_days = _base_days THEN
      NEW.purchase_days := NULL;
    ELSIF NEW.purchase_days < _base_days THEN
      RAISE EXCEPTION 'Solo se puede comprar más tiempo que el del plan';
    ELSIF NEW.purchase_days NOT IN (15, 30, 90, 180, 365, 540) THEN
      RAISE EXCEPTION 'Tiempo de compra inválido';
    ELSE
      _variant := public.renewal_plan_variant(NEW.service_id, NEW.purchase_days);
      IF _variant IS NOT NULL THEN
        _price_svc := _variant;
        _price_days := NEW.purchase_days;
      ELSE
        _price_days := _base_days;
      END IF;
      NEW.duration_days := NEW.purchase_days;
    END IF;
  END IF;

  SELECT sv.price, sv.promo_regular_price INTO _catalog, _promo_regular
  FROM public.services sv WHERE sv.id = _price_svc;
  IF _catalog IS NULL THEN
    NEW.custom_price := NULL;
    NEW.discount_percentage := NULL;
    NEW.reseller_sale_price := NULL;
    RETURN NEW;
  END IF;

  _legit := _catalog;
  -- NUEVO: proporcional a los días elegidos (sin efecto con la variante).
  IF NEW.purchase_days IS NOT NULL AND _price_days <> NEW.purchase_days THEN
    _legit := round(_legit / _price_days * NEW.purchase_days, 2);
  END IF;
  _is_reseller := public.has_role(NEW.user_id, 'reseller');

  IF _is_reseller THEN
    -- Precio de reseller sobre el precio REGULAR (durante una promo,
    -- services.price es el precio promo).
    _reseller_base := COALESCE(_promo_regular, _catalog);
    _legit := _reseller_base;

    SELECT custom_price, discount_percent INTO _rp
    FROM public.reseller_prices
    WHERE reseller_id = NEW.user_id AND service_id = _price_svc
    LIMIT 1;

    IF FOUND AND (_rp.custom_price IS NOT NULL OR _rp.discount_percent IS NOT NULL) THEN
      IF _rp.custom_price IS NOT NULL THEN
        _legit := _rp.custom_price;
      ELSE
        _legit := _reseller_base * (1 - _rp.discount_percent / 100.0);
      END IF;
    ELSE
      SELECT custom_price, discount_percent INTO _rp
      FROM public.reseller_price_defaults
      WHERE service_id = _price_svc
      LIMIT 1;

      IF FOUND THEN
        IF _rp.custom_price IS NOT NULL THEN
          _legit := _rp.custom_price;
        ELSIF _rp.discount_percent IS NOT NULL THEN
          _legit := _reseller_base * (1 - _rp.discount_percent / 100.0);
        END IF;
      END IF;
    END IF;

    -- Promo activa: el reseller paga como el cliente, salvo que su precio
    -- normal sea todavía menor.
    IF _promo_regular IS NOT NULL THEN
      _legit := LEAST(_legit, _catalog);
    END IF;

    -- NUEVO: proporcional a los días elegidos (sin efecto con la variante).
    IF NEW.purchase_days IS NOT NULL AND _price_days <> NEW.purchase_days THEN
      _legit := round(_legit / _price_days * NEW.purchase_days, 2);
    END IF;

    NEW.discount_percentage := NULL;

    -- Promoción de complemento para revendedores: porcentaje propio,
    -- aplicado sobre el precio de reseller. NULL/0 = no aplica.
    SELECT COALESCE(MAX(COALESCE(reseller_discount_percentage, 0)), 0) INTO _bundle_pct
    FROM public.bundle_promotions
    WHERE is_active = true AND reward_service_id = NEW.service_id;

    _legit := ROUND(_legit * (1 - COALESCE(_bundle_pct, 0) / 100.0), 2);
  ELSE
    IF NEW.promo_code_id IS NOT NULL AND COALESCE(NEW.discount_percentage, 0) > 0 THEN
      IF EXISTS (
        SELECT 1 FROM public.promo_codes
        WHERE id = NEW.promo_code_id AND is_active = true
      ) THEN
        _disc := LEAST(GREATEST(NEW.discount_percentage, 0), 30);
      END IF;
    ELSIF COALESCE(NEW.discount_percentage, 0) > 0 THEN
      SELECT COALESCE(pending_discount_percentage, 0) INTO _pending
      FROM public.profiles WHERE user_id = NEW.user_id;
      SELECT COALESCE(value::numeric, 50) INTO _accum_cap
      FROM public.app_settings WHERE key = 'promo_max_accumulated_percentage';
      _disc := LEAST(GREATEST(NEW.discount_percentage, 0), COALESCE(_pending, 0), COALESCE(_accum_cap, 50));
    END IF;

    NEW.discount_percentage := NULLIF(_disc, 0);

    SELECT COALESCE(MAX(discount_percentage), 0) INTO _bundle_pct
    FROM public.bundle_promotions
    WHERE is_active = true AND reward_service_id = NEW.service_id;

    _legit := ROUND(_legit * (1 - GREATEST(_disc, COALESCE(_bundle_pct, 0)) / 100.0), 2);
  END IF;

  IF NEW.custom_price IS NULL OR NEW.custom_price < _legit THEN
    NEW.custom_price := _legit;
  END IF;

  NEW.reseller_sale_price := NULL;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.validate_order_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _segment text;
  _base text;
  _duration_label text;
  _duration_days int;
  _qty int;
  _unit numeric;
  _reseller_base numeric;
  _expected numeric := 0;
  _expected_renewal numeric := 0;
  _is_renewal boolean;
  _renewal_days int;
  _scale_days int;
  _price_days int;
  _items int := 0;
  _matched int := 0;
  _svc record;
  _rp record;
  _gaming_product record;
  _promo_cap numeric;
  _discount_active boolean;
  _discount_applies_resellers boolean;
  _discount_min_items int;
  _discount_percentage numeric;
  _is_reseller boolean;
  _svc_ids uuid[] := ARRAY[]::uuid[];
  _svc_units numeric[] := ARRAY[]::numeric[];
  _bundle_allowance numeric := 0;
  _expected_discounted numeric;
  _expected_bundle numeric;
  _variant uuid;
BEGIN
  IF NEW.total IS NULL OR NEW.total < 0 THEN
    RAISE EXCEPTION 'Total de pedido inválido';
  END IF;

  _is_reseller := public.has_role(NEW.user_id, 'reseller');

  FOREACH _segment IN ARRAY string_to_array(COALESCE(NEW.product_name, ''), ', ')
  LOOP
    IF btrim(_segment) = '' THEN CONTINUE; END IF;

    _qty := COALESCE(NULLIF((regexp_match(_segment, 'x([0-9]+)\s*$'))[1], '')::int, 1);
    _base := btrim(regexp_replace(_segment, '\s*x[0-9]+\s*$', ''));
    _duration_label := (regexp_match(_base, '\(([^)]*)\)\s*$'))[1];
    _base := btrim(regexp_replace(_base, '\s*\([^)]*\)\s*$', ''));
    _items := _items + _qty;

    _duration_days := NULL;
    _is_renewal := _duration_label IS NOT NULL AND _duration_label ILIKE 'Renovación:%';
    -- NUEVO: tiempo de renovación elegido en el carrito, como
    -- "(Renovación: VORTEX-XXXX · 90 días)". Primero se busca la variante
    -- del catálogo con ese tiempo (por nombre y duration_days).
    _renewal_days := NULL;
    _scale_days := NULL;
    IF _is_renewal THEN
      _renewal_days := NULLIF((regexp_match(_duration_label, '·\s*([0-9]+)\s*d[ií]as'))[1], '')::int;
      _duration_days := _renewal_days;
    END IF;
    IF _duration_label IS NOT NULL AND NOT _is_renewal THEN
      _duration_days := CASE lower(btrim(_duration_label))
        WHEN '15 días' THEN 15
        WHEN '1 mes' THEN 30
        WHEN '3 meses' THEN 90
        WHEN '6 meses' THEN 180
        WHEN '1 año' THEN 365
        WHEN '18 meses' THEN 540
        ELSE NULL
      END;
    END IF;

    SELECT id, price, promo_regular_price, plan_type, duration_days INTO _svc
    FROM public.services
    WHERE lower(name) = lower(_base) AND (_duration_days IS NULL OR duration_days = _duration_days)
    ORDER BY price ASC LIMIT 1;

    -- NUEVO: ese tiempo no existe en el catálogo → proporcional al plan:
    -- se toma el servicio con ese nombre de menor precio POR DÍA (nunca
    -- más caro que el plan de la suscripción, que es con el que calcula el
    -- carrito) y se escala a los días elegidos más abajo.
    -- NUEVO (compra): también para una compra nueva con un tiempo que no
    -- está en el catálogo, "Servicio (15 días)" (antes esa línea se
    -- salteaba). Y el "menor precio por día" es el de ESTE usuario: para un
    -- reseller, su precio de reseller (misma cuenta que el bloque de abajo),
    -- no el de catálogo — si no, un reseller con precio propio podía quedar
    -- con un esperado mayor al que le cobra el carrito.
    IF NOT FOUND AND _duration_days IS NOT NULL THEN
      SELECT sv.id, sv.price, sv.promo_regular_price, sv.plan_type, sv.duration_days INTO _svc
      FROM public.services sv
      LEFT JOIN public.reseller_prices rp
        ON _is_reseller AND rp.reseller_id = NEW.user_id AND rp.service_id = sv.id
      LEFT JOIN public.reseller_price_defaults rd
        ON _is_reseller AND rd.service_id = sv.id
      WHERE lower(sv.name) = lower(_base)
        AND public.plan_type_days(sv.plan_type, sv.duration_days) > 0
      ORDER BY
        CASE
          WHEN NOT _is_reseller THEN sv.price
          ELSE LEAST(
            CASE
              WHEN rp.custom_price IS NOT NULL THEN rp.custom_price
              WHEN rp.discount_percent IS NOT NULL THEN COALESCE(sv.promo_regular_price, sv.price) * (1 - rp.discount_percent / 100.0)
              WHEN rd.custom_price IS NOT NULL THEN rd.custom_price
              WHEN rd.discount_percent IS NOT NULL THEN COALESCE(sv.promo_regular_price, sv.price) * (1 - rd.discount_percent / 100.0)
              ELSE COALESCE(sv.promo_regular_price, sv.price)
            END,
            CASE WHEN sv.promo_regular_price IS NOT NULL THEN sv.price END
          )
        END / public.plan_type_days(sv.plan_type, sv.duration_days) ASC
      LIMIT 1;
      IF FOUND THEN
        -- NUEVO (compra): si el catálogo tiene ese tiempo para el mismo
        -- producto con otro nombre, su precio; nunca proporcional cuando el
        -- precio ya está configurado (misma regla que
        -- enforce_subscription_price_on_insert y validate_payment_amount).
        _variant := public.renewal_plan_variant(_svc.id, _duration_days);
        IF _variant IS NOT NULL THEN
          SELECT id, price, promo_regular_price, plan_type, duration_days INTO _svc
          FROM public.services WHERE id = _variant;
        ELSE
          _scale_days := _duration_days;
        END IF;
      END IF;
    END IF;

    IF NOT FOUND THEN
      SELECT gp.id, gp.price INTO _gaming_product
      FROM public.gaming_products gp
      WHERE lower(gp.game_name || ' - ' || gp.package_name) = lower(_base)
      LIMIT 1;

      IF NOT FOUND THEN CONTINUE; END IF;

      _unit := _gaming_product.price;
      IF _is_reseller THEN
        SELECT custom_price, discount_percent INTO _rp
        FROM public.gaming_reseller_prices
        WHERE reseller_id = NEW.user_id AND gaming_product_id = _gaming_product.id
        LIMIT 1;
        IF FOUND AND (_rp.custom_price IS NOT NULL OR _rp.discount_percent IS NOT NULL) THEN
          IF _rp.custom_price IS NOT NULL THEN
            _unit := _rp.custom_price;
          ELSE
            _unit := _gaming_product.price * (1 - _rp.discount_percent / 100.0);
          END IF;
        ELSE
          SELECT custom_price, discount_percent INTO _rp
          FROM public.gaming_reseller_price_defaults
          WHERE gaming_product_id = _gaming_product.id
          LIMIT 1;
          IF FOUND THEN
            IF _rp.custom_price IS NOT NULL THEN
              _unit := _rp.custom_price;
            ELSIF _rp.discount_percent IS NOT NULL THEN
              _unit := _gaming_product.price * (1 - _rp.discount_percent / 100.0);
            END IF;
          END IF;
        END IF;
      END IF;

      _matched := _matched + 1;
      _expected := _expected + (_unit * _qty);
      CONTINUE;
    END IF;

    _unit := _svc.price;
    IF _is_reseller THEN
      -- Precio de reseller sobre el precio REGULAR (durante una promo,
      -- services.price es el precio promo).
      _reseller_base := COALESCE(_svc.promo_regular_price, _svc.price);
      _unit := _reseller_base;
      SELECT custom_price, discount_percent INTO _rp
      FROM public.reseller_prices
      WHERE reseller_id = NEW.user_id AND service_id = _svc.id
      LIMIT 1;
      IF FOUND AND (_rp.custom_price IS NOT NULL OR _rp.discount_percent IS NOT NULL) THEN
        IF _rp.custom_price IS NOT NULL THEN
          _unit := _rp.custom_price;
        ELSE
          _unit := _reseller_base * (1 - _rp.discount_percent / 100.0);
        END IF;
      ELSE
        SELECT custom_price, discount_percent INTO _rp
        FROM public.reseller_price_defaults
        WHERE service_id = _svc.id
        LIMIT 1;
        IF FOUND THEN
          IF _rp.custom_price IS NOT NULL THEN
            _unit := _rp.custom_price;
          ELSIF _rp.discount_percent IS NOT NULL THEN
            _unit := _reseller_base * (1 - _rp.discount_percent / 100.0);
          END IF;
        END IF;
      END IF;
      -- Promo activa: el reseller paga como el cliente, salvo que su precio
      -- normal sea todavía menor.
      IF _svc.promo_regular_price IS NOT NULL THEN
        _unit := LEAST(_unit, _svc.price);
      END IF;
    END IF;

    -- NUEVO: renovación proporcional (misma cuenta que
    -- proportionalRenewalPrice en src/lib/renewalPlanOptions.ts).
    IF _scale_days IS NOT NULL THEN
      _price_days := public.plan_type_days(_svc.plan_type, _svc.duration_days);
      IF _price_days > 0 AND _price_days <> _scale_days THEN
        _unit := round(_unit / _price_days * _scale_days, 2);
      END IF;
    END IF;

    _matched := _matched + 1;
    _expected := _expected + (_unit * _qty);
    _svc_ids := _svc_ids || _svc.id;
    _svc_units := _svc_units || _unit;
    IF _is_renewal THEN
      _expected_renewal := _expected_renewal + (_unit * _qty);
    END IF;
  END LOOP;

  IF _matched = 0 THEN RETURN NEW; END IF;

  -- Camino 1: descuento de código promocional / cantidad, sobre el total
  -- crudo (_expected), igual que antes.
  IF NEW.promo_discount_percentage IS NOT NULL AND NEW.promo_discount_percentage > 0 THEN
    SELECT COALESCE(value::numeric, 50) INTO _promo_cap
    FROM public.app_settings WHERE key = 'promo_max_accumulated_percentage';
    _expected_discounted := (_expected - _expected_renewal)
      * (1 - LEAST(GREATEST(NEW.promo_discount_percentage, 0), COALESCE(_promo_cap, 50)) / 100.0)
      + _expected_renewal;
  ELSE
    SELECT COALESCE(MAX(value) FILTER (WHERE key = 'discount_active'), 'true')::boolean,
           COALESCE(MAX(value) FILTER (WHERE key = 'discount_enabled'), 'true')::boolean,
           COALESCE(MAX(value) FILTER (WHERE key = 'discount_min_items'), '2')::int,
           COALESCE(MAX(value) FILTER (WHERE key = 'discount_percentage'), '10')::numeric
    INTO _discount_active, _discount_applies_resellers, _discount_min_items, _discount_percentage
    FROM public.app_settings
    WHERE key IN ('discount_active', 'discount_enabled', 'discount_min_items', 'discount_percentage');

    IF _discount_active AND (NOT _is_reseller OR _discount_applies_resellers) AND _items >= _discount_min_items THEN
      _expected_discounted := _expected * (1 - _discount_percentage / 100.0);
    ELSE
      _expected_discounted := _expected;
    END IF;
  END IF;

  -- Camino 2: descuento de bundle-promotion (complemento), también sobre el
  -- total crudo (_expected), no sobre el ya descontado por código/cantidad.
  _expected_bundle := _expected;
  IF array_length(_svc_ids, 1) IS NOT NULL THEN
    WITH cart_items AS (
      SELECT unnest(_svc_ids) AS sid, unnest(_svc_units) AS unit
    )
    SELECT COALESCE(MAX(
      r.unit * (CASE WHEN _is_reseller THEN COALESCE(bp.reseller_discount_percentage, 0) ELSE bp.discount_percentage END) / 100.0
    ), 0) INTO _bundle_allowance
    FROM public.bundle_promotions bp
    JOIN cart_items r ON r.sid = bp.reward_service_id
    WHERE bp.is_active = true AND EXISTS (SELECT 1 FROM cart_items t WHERE t.sid = bp.trigger_service_id);

    _expected_bundle := GREATEST(_expected - COALESCE(_bundle_allowance, 0), 0);
  END IF;

  -- Código/cantidad y bundle son excluyentes entre sí: el piso aceptado es
  -- el que da el mayor descuento de los dos, nunca la suma de ambos.
  _expected := LEAST(_expected_discounted, _expected_bundle);

  IF NEW.total < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El total del pedido no coincide con los precios del catálogo';
  END IF;

  RETURN NEW;
END;
$function$;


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

REVOKE EXECUTE ON FUNCTION public.enforce_subscription_price_on_insert() FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.validate_order_total() FROM anon, authenticated, PUBLIC;

NOTIFY pgrst, 'reload schema';
