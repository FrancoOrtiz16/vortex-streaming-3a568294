-- Corrige validate_order_total(): esta función no estaba en ninguna migración
-- previa del repo (drift detectado por introspección directa vía
-- pg_get_functiondef, igual que los casos documentados en
-- 20260712120000_documentar_estado_real_migraciones.sql). Se re-declara aquí
-- tal cual existía, con el fix aplicado.
--
-- Bug: para reconstruir el precio esperado, parsea `product_name` (ej.
-- "Netflix Premium (15 días) x1"), extrae la duración entre paréntesis solo
-- para descartarla, y busca el precio con
--   SELECT id, price FROM services WHERE lower(name) = lower(_base) LIMIT 1
-- Como cada plan de duración (15 días, 1 Mes, 3 Meses, 6 Meses, 1 Año) es una
-- fila distinta en `services` con el mismo nombre pero precio distinto, ese
-- LIMIT 1 sin filtrar por duración agarra una fila arbitraria — casi nunca la
-- que el cliente realmente compró — y rechaza pedidos válidos con "El total
-- del pedido no coincide con los precios del catálogo".
--
-- Fix: usar la duración ya extraída del paréntesis (mapeada a duration_days)
-- para matchear la fila exacta del catálogo. Si no se puede determinar la
-- duración (p.ej. renovaciones, cuyo paréntesis es "Renovación: <id>", o
-- recargas gaming sin duración), se mantiene el fallback anterior pero
-- eligiendo la variante más barata en vez de una arbitraria, para no
-- rechazar de más.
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
BEGIN
  IF NEW.total IS NULL OR NEW.total < 0 THEN
    RAISE EXCEPTION 'Total de pedido inválido';
  END IF;

  FOREACH _segment IN ARRAY string_to_array(COALESCE(NEW.product_name, ''), ', ') LOOP
    IF btrim(_segment) = '' THEN CONTINUE; END IF;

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

    IF NOT FOUND THEN CONTINUE; END IF;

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
  IF _matched = 0 THEN RETURN NEW; END IF;

  -- Descuento por combo (10% a partir de 2 unidades)
  IF _items >= 2 THEN _expected := _expected * 0.9; END IF;

  -- Tolerancia del 5% por redondeos/conversión
  IF NEW.total < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El total del pedido no coincide con los precios del catálogo';
  END IF;

  RETURN NEW;
END;
$function$;
