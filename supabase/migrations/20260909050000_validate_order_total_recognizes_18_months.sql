-- Se agrega la duración "18 Meses" (540 días) al catálogo (ver
-- PLAN_DURATION_OPTIONS en src/lib/durationVariants.ts y PLAN_TYPE_TO_DAYS
-- en src/lib/durationManager.ts). validate_order_total() solo reconocía
-- '15 días' | '1 mes' | '3 meses' | '6 meses' | '1 año' en el CASE que
-- parsea la duración del product_name de la orden — una línea de "18
-- Meses" caía al ELSE NULL y la validación de precio pasaba a compararse
-- contra la variante MÁS BARATA que comparte nombre en vez del precio real
-- de esa duración (mismo hueco que ya se documentó para gaming en
-- 20260909020000_validate_order_total_recognizes_gaming_lines.sql). No
-- rechazaba el checkout, pero dejaba esa duración sin validar de verdad.
--
-- Único cambio contra la versión anterior: se agrega el WHEN '18 meses'
-- al CASE. El resto de la función queda idéntico.
--
-- IMPORTANTE: este archivo no se aplica solo contra producción — hay que
-- pegarlo a mano en el SQL Editor de Supabase (ver MIGRATIONS_HISTORY.md).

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

    -- Capturar el paréntesis final (duración o "Renovación: <id>") antes de
    -- descartarlo, para poder matchear también por duration_days.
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

    -- Si se pudo determinar la duración comprada, exigir esa fila exacta del
    -- catálogo. Si no (renovación, recarga gaming, duración no estándar),
    -- usar la variante más barata entre las que comparten nombre, en vez de
    -- una fila arbitraria como antes.
    SELECT id, price INTO _svc
    FROM public.services
    WHERE lower(name) = lower(_base)
      AND (_duration_days IS NULL OR duration_days = _duration_days)
    ORDER BY price ASC
    LIMIT 1;

    IF NOT FOUND THEN
      -- No matcheó como servicio de streaming: probar como recarga gaming
      -- ("<game_name> - <package_name>", sin duración).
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
      -- Las recargas gaming nunca son renovaciones (sin vigencia/duración).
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
        -- Sin fila propia: cae al default global de resellers, igual que
        -- mergeResellerPriceRows()/useResellerPrice.ts en el frontend.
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
    IF _is_renewal THEN
      _expected_renewal := _expected_renewal + (_unit * _qty);
    END IF;
  END LOOP;

  -- Sin coincidencias en el catálogo: no se puede validar, se acepta
  IF _matched = 0 THEN
    RETURN NEW;
  END IF;

  -- Un código promocional o el crédito acumulado del dueño de un código
  -- reemplaza el descuento automático por cantidad — nunca se suman los dos
  -- (ver getCartDiscount() en src/store/cartStore.ts). Un reseller nunca
  -- trae promo_discount_percentage (CheckoutDialog.tsx ya lo fuerza a null
  -- para isReseller), así que en la práctica esta rama es siempre la del
  -- descuento por cantidad para un reseller.
  IF NEW.promo_discount_percentage IS NOT NULL AND NEW.promo_discount_percentage > 0 THEN
    SELECT COALESCE(value::numeric, 50) INTO _promo_cap
    FROM public.app_settings WHERE key = 'promo_max_accumulated_percentage';

    -- Las renovaciones nunca reciben el descuento del código/crédito (son
    -- solo para compras nuevas): quedan siempre a precio de catálogo pleno,
    -- fuera de la porción que se descuenta acá.
    _expected := (_expected - _expected_renewal)
      * (1 - LEAST(GREATEST(NEW.promo_discount_percentage, 0), COALESCE(_promo_cap, 50)) / 100.0)
      + _expected_renewal;
  ELSE
    -- Descuento automático por cantidad: mismos ajustes editables desde
    -- Admin → Ajustes (SettingsSection.tsx) que ya usa el carrito, no un
    -- 10%/2 fijo. Sigue incluyendo renovaciones, igual que en el frontend.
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

  -- Tolerancia del 5% por redondeos/conversión
  IF NEW.total < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El total del pedido no coincide con los precios del catálogo';
  END IF;

  RETURN NEW;
END;
$function$;
