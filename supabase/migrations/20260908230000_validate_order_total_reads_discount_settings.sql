-- validate_order_total() tenía hardcodeado "10% de descuento a partir de 2
-- unidades" para el descuento automático por cantidad, sin relación con los
-- ajustes reales que ya existen en app_settings y que el panel admin
-- (SettingsSection.tsx, sección "Ajustes") deja editar: discount_active
-- (interruptor maestro), discount_enabled (si también aplica a resellers),
-- discount_min_items y discount_percentage. El carrito ya lee esos mismos
-- ajustes en loadDiscountSettings() (src/store/cartStore.ts) — si un admin
-- cambiaba el mínimo de ítems o el %, el carrito reflejaba el cambio pero
-- esta validación seguía comparando contra el 10%/2 original, lista para
-- rechazar (o de casualidad aceptar) órdenes según valores que ya no regían.
--
-- Fix: lee los mismos cuatro ajustes desde app_settings, con los mismos
-- defaults que usa el frontend (active=true, appliesToResellers=true,
-- minItems=2, percentage=10) para cuando alguno no está seteado, y respeta
-- también que un reseller solo recibe el descuento si discount_enabled lo
-- permite — igual que getCartDiscount() en el carrito.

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
  _items int := 0;
  _matched int := 0;
  _svc record;
  _rp record;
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

    IF _duration_label IS NOT NULL AND _duration_label NOT ILIKE 'Renovación:%' THEN
      _duration_days := CASE lower(btrim(_duration_label))
        WHEN '15 días' THEN 15
        WHEN '1 mes' THEN 30
        WHEN '3 meses' THEN 90
        WHEN '6 meses' THEN 180
        WHEN '1 año' THEN 365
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
      CONTINUE;
    END IF;

    _unit := _svc.price;

    SELECT custom_price, discount_percent INTO _rp
    FROM public.reseller_prices
    WHERE reseller_id = NEW.user_id AND service_id = _svc.id
    LIMIT 1;

    IF FOUND THEN
      IF _rp.custom_price IS NOT NULL THEN
        _unit := _rp.custom_price;
      ELSIF _rp.discount_percent IS NOT NULL THEN
        _unit := _svc.price * (1 - _rp.discount_percent / 100.0);
      END IF;
    END IF;

    _matched := _matched + 1;
    _expected := _expected + (_unit * _qty);
  END LOOP;

  -- Sin coincidencias en el catálogo: no se puede validar, se acepta
  IF _matched = 0 THEN
    RETURN NEW;
  END IF;

  -- Un código promocional o el crédito acumulado del dueño de un código
  -- reemplaza el descuento automático por cantidad — nunca se suman los dos
  -- (ver getCartDiscount() en src/store/cartStore.ts).
  IF NEW.promo_discount_percentage IS NOT NULL AND NEW.promo_discount_percentage > 0 THEN
    SELECT COALESCE(value::numeric, 50) INTO _promo_cap
    FROM public.app_settings WHERE key = 'promo_max_accumulated_percentage';

    _expected := _expected * (1 - LEAST(GREATEST(NEW.promo_discount_percentage, 0), COALESCE(_promo_cap, 50)) / 100.0);
  ELSE
    -- Descuento automático por cantidad: mismos ajustes editables desde
    -- Admin → Ajustes (SettingsSection.tsx) que ya usa el carrito, no un
    -- 10%/2 fijo. Mismos defaults que loadDiscountSettings() en
    -- cartStore.ts para cuando algún ajuste todavía no está seteado.
    SELECT
      COALESCE(MAX(value) FILTER (WHERE key = 'discount_active'), 'true')::boolean,
      COALESCE(MAX(value) FILTER (WHERE key = 'discount_enabled'), 'true')::boolean,
      COALESCE(MAX(value) FILTER (WHERE key = 'discount_min_items'), '2')::int,
      COALESCE(MAX(value) FILTER (WHERE key = 'discount_percentage'), '10')::numeric
    INTO _discount_active, _discount_applies_resellers, _discount_min_items, _discount_percentage
    FROM public.app_settings
    WHERE key IN ('discount_active', 'discount_enabled', 'discount_min_items', 'discount_percentage');

    _is_reseller := public.has_role(NEW.user_id, 'reseller');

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
