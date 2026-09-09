-- Corrige una inconsistencia introducida en el fix anterior
-- (20260908245000_subscription_price_reseller_defaults_and_owner_credit.sql):
-- la rama de crédito acumulado del dueño de un código topaba el descuento a
-- un 30% fijo (la franja máxima de UN SOLO canje de código), pero el
-- crédito acumulado puede legítimamente superar eso — se acumula hasta
-- `app_settings.promo_max_accumulated_percentage` (50% por defecto, ver
-- redeem_promo_code() en promo_codes_setup.sql), que es el mismo límite
-- que ya usa validate_order_total() para el total de la orden.
--
-- Sin este fix, un cliente con más de 30% acumulado legítimamente vería su
-- orden aceptada (validate_order_total permite hasta el % configurado) pero
-- su suscripción creada con un descuento topado a 30% — el mismo patrón de
-- "dos triggers hermanos desincronizados" que ya se corrigió una vez esta
-- semana, ahora en el sentido opuesto.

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
BEGIN
  -- Los administradores (y los procesos internos sin sesión) pueden fijar
  -- precios libremente; el cliente no.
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
      -- Sin fila propia (o fila vacía): cae al default global de
      -- resellers, igual que mergeResellerPriceRows()/useResellerPrice.ts
      -- en el frontend — un reseller sin override puntual paga el precio
      -- default configurado para todos, no el de catálogo completo.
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

    -- Un reseller nunca acumula descuento de código/crédito encima de su
    -- tarifa (ya compra a su propio precio configurado) — mismo criterio
    -- que enforce_gaming_topup_price().
    NEW.discount_percentage := NULL;
    _legit := ROUND(_legit, 2);
  ELSE
    -- Un descuento solo vale si viene de un código promocional activo, o
    -- del crédito acumulado del dueño de un código (sin promo_code_id,
    -- ver CheckoutDialog.tsx promoOverride tipo 'owner_credit').
    IF NEW.promo_code_id IS NOT NULL AND COALESCE(NEW.discount_percentage, 0) > 0 THEN
      -- Un solo canje de código nunca supera el 30% (ver
      -- preview_promo_code/redeem_promo_code) — no reward_percentage, que
      -- es la recompensa del dueño del código y no tiene relación con el
      -- descuento del cliente.
      IF EXISTS (
        SELECT 1 FROM public.promo_codes
        WHERE id = NEW.promo_code_id AND is_active = true
      ) THEN
        _disc := LEAST(GREATEST(NEW.discount_percentage, 0), 30);
      END IF;
    ELSIF COALESCE(NEW.discount_percentage, 0) > 0 THEN
      -- El crédito acumulado sí puede superar 30% (se acumula hasta
      -- promo_max_accumulated_percentage, 50% por defecto) — mismo tope
      -- que usa validate_order_total() para el total de la orden.
      SELECT COALESCE(pending_discount_percentage, 0) INTO _pending
      FROM public.profiles WHERE user_id = NEW.user_id;
      SELECT COALESCE(value::numeric, 50) INTO _accum_cap
      FROM public.app_settings WHERE key = 'promo_max_accumulated_percentage';
      _disc := LEAST(GREATEST(NEW.discount_percentage, 0), COALESCE(_pending, 0), COALESCE(_accum_cap, 50));
    END IF;

    NEW.discount_percentage := NULLIF(_disc, 0);
    _legit := ROUND(_legit * (1 - _disc / 100.0), 2);
  END IF;

  -- Nunca por debajo del precio legítimo calculado en el servidor.
  IF NEW.custom_price IS NULL OR NEW.custom_price < _legit THEN
    NEW.custom_price := _legit;
  END IF;

  NEW.reseller_sale_price := NULL;

  RETURN NEW;
END;
$function$;
