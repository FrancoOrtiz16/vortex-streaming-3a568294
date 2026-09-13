ALTER TABLE public.bundle_promotions
  ADD COLUMN IF NOT EXISTS reseller_discount_percentage numeric;

ALTER TABLE public.bundle_promotions
  DROP CONSTRAINT IF EXISTS bundle_promotions_reseller_pct_range;

ALTER TABLE public.bundle_promotions
  ADD CONSTRAINT bundle_promotions_reseller_pct_range
  CHECK (reseller_discount_percentage IS NULL OR (reseller_discount_percentage >= 0 AND reseller_discount_percentage <= 90));

CREATE OR REPLACE FUNCTION public.enforce_subscription_price_on_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _catalog numeric;
  _legit numeric;
  _rp record;
  _disc numeric := 0;
  _is_reseller boolean;
  _pending numeric;
  _accum_cap numeric;
  _bundle_pct numeric := 0;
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

  SELECT sv.price INTO _catalog FROM public.services sv WHERE sv.id = NEW.service_id;
  IF _catalog IS NULL THEN
    NEW.custom_price := NULL;
    NEW.discount_percentage := NULL;
    NEW.reseller_sale_price := NULL;
    RETURN NEW;
  END IF;

  _legit := _catalog;
  _is_reseller := public.has_role(NEW.user_id, 'reseller');

  IF _is_reseller THEN
    SELECT custom_price, discount_percent INTO _rp
    FROM public.reseller_prices
    WHERE reseller_id = NEW.user_id AND service_id = NEW.service_id
    LIMIT 1;

    IF FOUND AND (_rp.custom_price IS NOT NULL OR _rp.discount_percent IS NOT NULL) THEN
      IF _rp.custom_price IS NOT NULL THEN
        _legit := _rp.custom_price;
      ELSE
        _legit := _catalog * (1 - _rp.discount_percent / 100.0);
      END IF;
    ELSE
      SELECT custom_price, discount_percent INTO _rp
      FROM public.reseller_price_defaults
      WHERE service_id = NEW.service_id
      LIMIT 1;

      IF FOUND THEN
        IF _rp.custom_price IS NOT NULL THEN
          _legit := _rp.custom_price;
        ELSIF _rp.discount_percent IS NOT NULL THEN
          _legit := _catalog * (1 - _rp.discount_percent / 100.0);
        END IF;
      END IF;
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
  _expected numeric := 0;
  _expected_renewal numeric := 0;
  _is_renewal boolean;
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
BEGIN
  IF NEW.total IS NULL OR NEW.total < 0 THEN
    RAISE EXCEPTION 'Total de pedido inválido';
  END IF;

  _is_reseller := public.has_role(NEW.user_id, 'reseller');

  FOREACH _segment IN ARRAY string_to_array(COALESCE(NEW.product_name, ''), ', ')
  LOOP
    IF btrim(_segment) = '' THEN
      CONTINUE;
    END IF;

    _qty := COALESCE(NULLIF((regexp_match(_segment, 'x([0-9]+)\s*$'))[1], '')::int, 1);
    _base := btrim(regexp_replace(_segment, '\s*x[0-9]+\s*$', ''));

    _duration_label := (regexp_match(_base, '\(([^)]*)\)\s*$'))[1];
    _base := btrim(regexp_replace(_base, '\s*\([^)]*\)\s*$', ''));

    _items := _items + _qty;
    _duration_days := NULL;
    _is_renewal := _duration_label IS NOT NULL AND _duration_label ILIKE 'Renovación:%';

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

    SELECT id, price INTO _svc
    FROM public.services
    WHERE lower(name) = lower(_base)
      AND (_duration_days IS NULL OR duration_days = _duration_days)
    ORDER BY price ASC
    LIMIT 1;

    IF NOT FOUND THEN
      SELECT gp.id, gp.price INTO _gaming_product
      FROM public.gaming_products gp
      WHERE lower(gp.game_name || ' - ' || gp.package_name) = lower(_base)
      LIMIT 1;

      IF NOT FOUND THEN
        CONTINUE;
      END IF;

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
      SELECT custom_price, discount_percent INTO _rp
      FROM public.reseller_prices
      WHERE reseller_id = NEW.user_id AND service_id = _svc.id
      LIMIT 1;

      IF FOUND AND (_rp.custom_price IS NOT NULL OR _rp.discount_percent IS NOT NULL) THEN
        IF _rp.custom_price IS NOT NULL THEN
          _unit := _rp.custom_price;
        ELSE
          _unit := _svc.price * (1 - _rp.discount_percent / 100.0);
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
            _unit := _svc.price * (1 - _rp.discount_percent / 100.0);
          END IF;
        END IF;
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

  IF _matched = 0 THEN
    RETURN NEW;
  END IF;

  IF NEW.promo_discount_percentage IS NOT NULL AND NEW.promo_discount_percentage > 0 THEN
    SELECT COALESCE(value::numeric, 50) INTO _promo_cap
    FROM public.app_settings WHERE key = 'promo_max_accumulated_percentage';

    _expected := (_expected - _expected_renewal)
      * (1 - LEAST(GREATEST(NEW.promo_discount_percentage, 0), COALESCE(_promo_cap, 50)) / 100.0)
      + _expected_renewal;
  ELSE
    SELECT
      COALESCE(MAX(value) FILTER (WHERE key = 'discount_active'), 'true')::boolean,
      COALESCE(MAX(value) FILTER (WHERE key = 'discount_enabled'), 'true')::boolean,
      COALESCE(MAX(value) FILTER (WHERE key = 'discount_min_items'), '2')::int,
      COALESCE(MAX(value) FILTER (WHERE key = 'discount_percentage'), '10')::numeric
    INTO _discount_active, _discount_applies_resellers, _discount_min_items, _discount_percentage
    FROM public.app_settings
    WHERE key IN ('discount_active', 'discount_enabled', 'discount_min_items', 'discount_percentage');

    IF _discount_active
       AND (NOT _is_reseller OR _discount_applies_resellers)
       AND _items >= _discount_min_items
    THEN
      _expected := _expected * (1 - _discount_percentage / 100.0);
    END IF;
  END IF;

  -- Promoción de complemento: si el pedido trae a la vez el producto que
  -- dispara una promo activa y el producto en oferta, se tolera el
  -- descuento de UNA sola unidad en oferta. Los revendedores usan su
  -- propio porcentaje (reseller_discount_percentage); si está vacío o en 0,
  -- no hay descuento para ellos.
  IF array_length(_svc_ids, 1) IS NOT NULL THEN
    WITH cart_items AS (
      SELECT unnest(_svc_ids) AS sid, unnest(_svc_units) AS unit
    )
    SELECT COALESCE(MAX(
      r.unit * (CASE WHEN _is_reseller
                     THEN COALESCE(bp.reseller_discount_percentage, 0)
                     ELSE bp.discount_percentage END) / 100.0
    ), 0)
    INTO _bundle_allowance
    FROM public.bundle_promotions bp
    JOIN cart_items r ON r.sid = bp.reward_service_id
    WHERE bp.is_active = true
      AND EXISTS (SELECT 1 FROM cart_items t WHERE t.sid = bp.trigger_service_id);

    _expected := GREATEST(_expected - COALESCE(_bundle_allowance, 0), 0);
  END IF;

  IF NEW.total < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El total del pedido no coincide con los precios del catálogo';
  END IF;

  RETURN NEW;
END;
$function$;