-- BUG: validate_order_total() (trigger BEFORE INSERT/UPDATE en `orders` que
-- genera "El total del pedido no coincide con los precios del catálogo") no
-- tenía ninguna noción de códigos promocionales ni de crédito acumulado del
-- dueño de un código. Solo conocía dos ajustes al precio de catálogo: el
-- precio configurado de un reseller (`reseller_prices`) y un descuento fijo
-- del 10% asumido "a partir de 2 unidades" en el carrito.
--
-- Cualquier compra pagada con un código promocional (20-30% de descuento,
-- ver preview_promo_code/redeem_promo_code en promo_codes_setup.sql) o con
-- el crédito acumulado del dueño de un código quedaba, con el total
-- correcto, muy por debajo del máximo 10% que esta función toleraba —
-- rechazando siempre la orden en el INSERT, con el total ya calculado bien
-- por el cliente. Es el mismo tipo de bug que ya tuvo este trigger antes
-- (ver MIGRATIONS_HISTORY.md, 2026-08-15: "tomaba una fila arbitraria de
-- services e ignoraba la duración del plan, rechazando pedidos válidos"),
-- ahora por no contemplar una variable nueva del pedido.
--
-- Fix: si el insert trae `promo_discount_percentage` (columna que
-- CheckoutDialog.tsx ya manda en el insert inicial, no solo en el UPDATE de
-- auditoría posterior), se usa ese % en vez del 10% fijo — igual que en
-- getCartDiscount() (src/store/cartStore.ts), donde un código promocional o
-- el crédito acumulado del dueño REEMPLAZAN el descuento automático por
-- cantidad, nunca se suman los dos. Se topa defensivamente al mismo límite
-- real del sistema (app_settings.promo_max_accumulated_percentage, 50% por
-- defecto — el tope de acumulación del dueño; un solo canje de código nunca
-- pasa de 30%, pero el crédito acumulado sí puede llegar hasta ese tope).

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
  ELSIF _items >= 2 THEN
    -- Descuento por combo (10% a partir de 2 unidades)
    _expected := _expected * 0.9;
  END IF;

  -- Tolerancia del 5% por redondeos/conversión
  IF NEW.total < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El total del pedido no coincide con los precios del catálogo';
  END IF;

  RETURN NEW;
END;
$function$;
