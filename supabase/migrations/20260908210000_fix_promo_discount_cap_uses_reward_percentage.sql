-- BUG: enforce_subscription_price_on_insert() y enforce_gaming_topup_price()
-- usaban promo_codes.reward_percentage (la recompensa/crédito que se
-- acumula el DUEÑO del código, ver promo_codes_setup.sql sección 7b) como si
-- fuera el tope máximo de descuento que puede recibir el CLIENTE que lo
-- canjea. Son conceptos distintos: el descuento real al cliente siempre
-- sale de una franja fija (20% con 1 solo ítem streaming en el carrito, 30%
-- con más de uno — ver preview_promo_code/redeem_promo_code), mientras que
-- reward_percentage es configurable por admin y por defecto es 5%
-- (PromoCodesSection.tsx, "Recompensa para el titular").
--
-- Con el bug, cualquier código con reward_percentage bajo (el caso más
-- común, ya que 5% es el default) recortaba en el servidor un descuento de
-- 20-30% legítimamente mostrado y cobrado al cliente en el checkout,
-- dejando el custom_price/unit_price de la suscripción o el pedido gaming
-- por encima de lo que el cliente pagó según el total de su orden — la
-- causa más probable de que el total de la orden termine sin coincidir con
-- lo que las filas hijas (subscriptions/gaming_topup_orders) reflejan.
--
-- Fix: el tope pasa a ser un valor fijo (30% para suscripciones streaming,
-- igual que la franja máxima real; 5% para recargas gaming, igual al tope
-- GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE aplicado en el frontend —
-- src/lib/gamingPricing.ts — porque el margen de esas recargas no soporta
-- el descuento completo de streaming). Si alguno de esos dos valores
-- cambia, hay que actualizar este trigger junto con su contraparte en el
-- frontend.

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

  SELECT custom_price, discount_percent INTO _rp
  FROM public.reseller_prices
  WHERE reseller_id = NEW.user_id AND service_id = NEW.service_id
  LIMIT 1;

  IF FOUND THEN
    IF _rp.custom_price IS NOT NULL THEN
      _legit := _rp.custom_price;
    ELSIF _rp.discount_percent IS NOT NULL THEN
      _legit := _catalog * (1 - _rp.discount_percent / 100.0);
    END IF;
  END IF;

  -- Un descuento solo vale si viene de un código promocional activo. El tope
  -- real es la franja máxima que cualquier código puede otorgar (30%, ver
  -- preview_promo_code/redeem_promo_code) — no reward_percentage, que es la
  -- recompensa del dueño del código y no tiene relación con el descuento
  -- del cliente.
  IF NEW.promo_code_id IS NOT NULL AND COALESCE(NEW.discount_percentage, 0) > 0 THEN
    IF EXISTS (
      SELECT 1 FROM public.promo_codes
      WHERE id = NEW.promo_code_id AND is_active = true
    ) THEN
      _disc := LEAST(GREATEST(NEW.discount_percentage, 0), 30);
    END IF;
  END IF;

  NEW.discount_percentage := NULLIF(_disc, 0);
  _legit := ROUND(_legit * (1 - _disc / 100.0), 2);

  -- Nunca por debajo del precio legítimo calculado en el servidor.
  IF NEW.custom_price IS NULL OR NEW.custom_price < _legit THEN
    NEW.custom_price := _legit;
  END IF;

  NEW.reseller_sale_price := NULL;

  RETURN NEW;
END;
$function$;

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

    -- Un reseller nunca acumula descuentos promocionales encima de su tarifa.
    NEW.discount_percentage := NULL;
  ELSE
    _claimed_discount := COALESCE(NEW.discount_percentage, 0);

    -- Tope fijo (5%), igual a GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE en el
    -- frontend (src/lib/gamingPricing.ts) — las recargas gaming tienen
    -- margen más ajustado que streaming y no soportan el 20-30% completo.
    -- Antes se usaba reward_percentage (la recompensa del DUEÑO del código,
    -- no el descuento del cliente), lo que recortaba o inflaba el tope según
    -- cómo esté configurado cada código en vez de aplicar siempre el mismo
    -- límite de negocio.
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
    _allowed_discount := GREATEST(_allowed_discount, COALESCE(_pending, 0));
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

REVOKE ALL ON FUNCTION public.enforce_gaming_topup_price() FROM PUBLIC, anon, authenticated;
