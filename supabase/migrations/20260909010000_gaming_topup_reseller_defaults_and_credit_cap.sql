-- Dos bugs de la auditoría del 2026-09-08/09 en enforce_gaming_topup_price():
--
-- 1. Igual que con suscripciones streaming: un reseller sin fila propia en
--    `gaming_reseller_prices` (dependiente solo del default global en
--    `gaming_reseller_price_defaults`) pagaba precio de catálogo completo,
--    porque el trigger solo miraba la fila puntual. Ya se corrigió el
--    mismo problema del lado del frontend (useResellerGamingPrice.ts,
--    gamingPricing.ts) — acá es la contraparte server-side.
--
-- 2. El crédito acumulado del dueño de un código (`pending_discount_percentage`,
--    puede llegar hasta 50% por diseño) se usaba SIN el tope de 5% que sí
--    aplica la rama de `promo_code_id` — a diferencia del frontend
--    (GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE, aplicado parejo a cualquier
--    origen del descuento en cartStore.ts). Un cliente con crédito
--    acumulado alto podía insertar un pedido gaming con un descuento mucho
--    mayor al que el negocio tolera para ese margen.

CREATE OR REPLACE FUNCTION public.enforce_gaming_topup_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _base numeric;
  _expected numeric;
  _rp record;
  _claimed_discount numeric;
  _allowed_discount numeric := 0;
  _pending numeric;
BEGIN
  -- Los administradores pueden fijar precios manuales (ventas especiales).
  IF auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.gaming_product_id IS NULL THEN
    RAISE EXCEPTION 'El pedido debe estar asociado a un producto del catálogo';
  END IF;

  SELECT price INTO _base FROM public.gaming_products WHERE id = NEW.gaming_product_id;
  IF _base IS NULL THEN
    RAISE EXCEPTION 'Producto de catálogo inexistente';
  END IF;

  IF public.has_role(NEW.user_id, 'reseller') THEN
    SELECT custom_price, discount_percent INTO _rp
    FROM public.gaming_reseller_prices
    WHERE reseller_id = NEW.user_id AND gaming_product_id = NEW.gaming_product_id
    LIMIT 1;

    IF FOUND AND (_rp.custom_price IS NOT NULL OR _rp.discount_percent IS NOT NULL) THEN
      IF _rp.custom_price IS NOT NULL THEN
        _expected := _rp.custom_price;
      ELSE
        _expected := _base * (1 - _rp.discount_percent / 100.0);
      END IF;
    ELSE
      -- Sin fila propia: cae al default global de resellers, igual que
      -- mergeGamingResellerPriceRows()/useResellerGamingPrice.ts en el
      -- frontend.
      SELECT custom_price, discount_percent INTO _rp
      FROM public.gaming_reseller_price_defaults
      WHERE gaming_product_id = NEW.gaming_product_id
      LIMIT 1;

      IF FOUND THEN
        IF _rp.custom_price IS NOT NULL THEN
          _expected := _rp.custom_price;
        ELSIF _rp.discount_percent IS NOT NULL THEN
          _expected := _base * (1 - _rp.discount_percent / 100.0);
        ELSE
          _expected := _base;
        END IF;
      ELSE
        _expected := _base;
      END IF;
    END IF;

    -- Un reseller nunca acumula descuentos promocionales encima de su tarifa.
    NEW.discount_percentage := NULL;
  ELSE
    _claimed_discount := COALESCE(NEW.discount_percentage, 0);

    -- Tope fijo (5%), igual a GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE en el
    -- frontend (src/lib/gamingPricing.ts) — las recargas gaming tienen
    -- margen más ajustado que streaming y no soportan el 20-30%/50%
    -- completo, venga de un código promocional o del crédito acumulado
    -- del dueño de uno (antes este último no tenía ningún tope acá).
    IF NEW.promo_code_id IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.promo_codes
        WHERE id = NEW.promo_code_id AND is_active = true
      ) THEN
        _allowed_discount := GREATEST(_allowed_discount, 5);
      END IF;
    END IF;

    SELECT COALESCE(pending_discount_percentage, 0) INTO _pending
    FROM public.profiles WHERE user_id = NEW.user_id;
    _allowed_discount := GREATEST(_allowed_discount, LEAST(COALESCE(_pending, 0), 5));
    _allowed_discount := LEAST(GREATEST(_allowed_discount, 0), 100);

    IF _claimed_discount > _allowed_discount THEN
      _claimed_discount := _allowed_discount;
    END IF;
    IF _claimed_discount < 0 THEN
      _claimed_discount := 0;
    END IF;

    NEW.discount_percentage := NULLIF(_claimed_discount, 0);
    _expected := _base * (1 - _claimed_discount / 100.0);
  END IF;

  IF NEW.quantity IS NULL OR NEW.quantity < 1 THEN
    NEW.quantity := 1;
  END IF;

  NEW.unit_price := round(_expected::numeric, 2);
  IF NEW.custom_price IS NOT NULL THEN
    NEW.custom_price := round(_expected::numeric, 2);
  END IF;

  RETURN NEW;
END;
$function$;
