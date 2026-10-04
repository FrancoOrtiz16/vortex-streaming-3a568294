-- Renovación con tiempo a elección del cliente
--
-- En el carrito, cada renovación tiene un selector "Renovar por:" con 15
-- días, 1 mes, 3 meses, 6 meses, 1 año y 18 meses, más el plan de la
-- suscripción (RenewalPlanSelector, src/lib/renewalPlanOptions.ts). Precio:
--   - si el catálogo tiene esa duración como variante del MISMO producto
--     (mismo group_name, account_type y tier_name), su precio;
--   - si no, proporcional al plan: precio del plan / días del plan × días.
-- Para un reseller, sobre su precio de reseller. Si el cliente no elige
-- nada, se renueva con el plan de su suscripción, como siempre.
--
-- 1. plan_type_days(): plan_type → días, mismo mapa que PLAN_TYPE_TO_DAYS
--    (src/lib/durationManager.ts). Lo usan los dos triggers.
-- 2. payment_history.renewal_days / renewal_service_id: el tiempo elegido
--    y la variante del catálogo usada (NULL si es proporcional).
--    approvePayment suma renewal_days. La suscripción NO cambia de plan.
-- 3. validate_order_total(): la línea de renovación del pedido ahora puede
--    traer "· N días"; busca la variante con ese tiempo o, si no existe,
--    escala el precio por días. Partes marcadas "NUEVO"; el resto es la
--    versión de 20260927000000_service_price_promotions.sql.
-- 4. validate_payment_amount(): valida el pago contra el tiempo elegido.
--    Partes marcadas "NUEVO"; el resto es la versión de 20260913225330.
--
-- Verificado contra producción el 2026-10-04 (pg_get_functiondef):
-- validate_order_total era idéntica a la versión de 20260927000000, y
-- validate_payment_amount ya tenía una primera versión de este mismo archivo
-- (solo renewal_service_id, sin renewal_days ni precio proporcional) sobre
-- la base de 20260913225330. Esta versión la reemplaza; el ADD COLUMN IF NOT
-- EXISTS de renewal_service_id no hace nada si ya existe.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

CREATE OR REPLACE FUNCTION public.plan_type_days(p_plan_type text, p_duration_days integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT CASE btrim(COALESCE(p_plan_type, ''))
    WHEN '15 días' THEN 15
    WHEN '15 Días' THEN 15
    WHEN '1 Mes' THEN 30
    WHEN '2 Meses' THEN 60
    WHEN '3 Meses' THEN 90
    WHEN '6 Meses' THEN 180
    WHEN '1 Año' THEN 365
    WHEN '18 Meses' THEN 540
    ELSE NULLIF(p_duration_days, 0)
  END;
$function$;

ALTER TABLE public.payment_history
  ADD COLUMN IF NOT EXISTS renewal_days integer CHECK (renewal_days IS NULL OR (renewal_days > 0 AND renewal_days <= 540)),
  ADD COLUMN IF NOT EXISTS renewal_service_id uuid REFERENCES public.services(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.payment_history.renewal_days IS
  'Renovaciones: días que eligió el cliente en el carrito, cuando no son los del plan de la suscripción. approvePayment suma estos días.';
COMMENT ON COLUMN public.payment_history.renewal_service_id IS
  'Renovaciones: variante del catálogo (mismo producto) con el tiempo elegido. NULL con renewal_days = precio proporcional al plan.';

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
    IF NOT FOUND AND _renewal_days IS NOT NULL THEN
      SELECT id, price, promo_regular_price, plan_type, duration_days INTO _svc
      FROM public.services
      WHERE lower(name) = lower(_base)
        AND public.plan_type_days(plan_type, duration_days) > 0
      ORDER BY price / public.plan_type_days(plan_type, duration_days) ASC LIMIT 1;
      IF FOUND THEN
        _scale_days := _renewal_days;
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
  _alt record;
  _base_days int;
  _price_days int;
  _is_plan_choice boolean := false;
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

  SELECT s.service_id, s.custom_price INTO _svc_id, _custom
  FROM public.subscriptions s
  WHERE s.id = NEW.subscription_id;

  -- NUEVO: tiempo de renovación elegido en el carrito (renewal_days). El
  -- monto se valida contra ese tiempo: precio de la variante del catálogo
  -- (renewal_service_id) o, si no existe, proporcional al plan de la
  -- suscripción. Misma regla que src/lib/renewalPlanOptions.ts.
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

    IF NEW.renewal_service_id IS NOT NULL AND NEW.renewal_service_id IS DISTINCT FROM _svc_id THEN
      -- La variante tiene que ser del MISMO producto (mismo group_name,
      -- account_type y tier_name), disponible, renovable y de ese tiempo —
      -- si no, se podría pagar otro servicio más barato y sumar sus días.
      SELECT group_name, account_type, tier_name, plan_type, duration_days INTO _alt
      FROM public.services
      WHERE id = NEW.renewal_service_id
        AND is_available = true
        AND COALESCE(is_renewable, true) = true;

      IF _alt IS NULL OR _cur.group_name IS NULL
         OR _alt.group_name IS DISTINCT FROM _cur.group_name
         OR _alt.account_type IS DISTINCT FROM _cur.account_type
         OR _alt.tier_name IS DISTINCT FROM _cur.tier_name
         OR public.plan_type_days(_alt.plan_type, _alt.duration_days) IS DISTINCT FROM NEW.renewal_days THEN
        RAISE EXCEPTION 'El tiempo de renovación elegido no corresponde a este servicio';
      END IF;

      _svc_id := NEW.renewal_service_id;
      _price_days := NEW.renewal_days;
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

REVOKE EXECUTE ON FUNCTION public.validate_order_total() FROM anon, authenticated, PUBLIC;

NOTIFY pgrst, 'reload schema';
