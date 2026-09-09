-- Dos bugs críticos encontrados en la auditoría del 2026-09-08, mismo
-- patrón que el del código promocional (una fuente de validación de precio
-- que no se actualizó junto con una funcionalidad ya soportada en otro
-- lado):
--
-- 1. Un reseller SIN fila propia en `reseller_prices` (el caso más común:
--    el admin configura un precio "default" para todos los resellers en
--    `reseller_price_defaults` en vez de uno por uno) tenía el checkout
--    roto siempre. El frontend (useResellerPrice.ts/mergeResellerPriceRows)
--    ya sabe mezclar default + override, pero este trigger solo miraba
--    `reseller_prices` — el precio "legítimo" que calculaba era el de
--    catálogo completo, muy por encima del total real con descuento que
--    mandaba el cliente, y el INSERT quedaba rechazado.
--
-- 2. El crédito acumulado del dueño de un código promocional
--    (`profiles.pending_discount_percentage`, aplicado automático sin que
--    el cliente escriba ningún código — ver CheckoutDialog.tsx,
--    promoOverride tipo 'owner_credit') no tenía ninguna rama acá, a
--    diferencia de enforce_gaming_topup_price() que sí la contempla. El
--    resultado no era un rechazo visible: la suscripción se creaba con
--    precio de catálogo completo (mal, sin el descuento), el crédito del
--    cliente ya se había gastado, y el insert de `payment_history`
--    posterior (que sí valida el descuento) fallaba — pero ese error se
--    traga en el catch de CheckoutDialog.tsx con un simple console.warn,
--    así que el pedido quedaba pagado pero invisible para el admin, sin
--    ningún error visible para nadie.
--
-- Fix: agrega el fallback a `reseller_price_defaults` (mismo criterio que
-- mergeResellerPriceRows() — el override manda si existe), fuerza
-- discount_percentage a NULL para resellers (nunca acumulan descuento de
-- código/crédito encima de su tarifa, mismo criterio que
-- enforce_gaming_topup_price()), y agrega la rama de crédito acumulado
-- (tope 30%, la franja máxima real de cualquier código) para clientes
-- normales sin promo_code_id.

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
    -- ver CheckoutDialog.tsx promoOverride tipo 'owner_credit'). El tope
    -- real es la franja máxima que cualquier código puede otorgar (30%,
    -- ver preview_promo_code/redeem_promo_code) — no reward_percentage,
    -- que es la recompensa del dueño del código y no tiene relación con
    -- el descuento del cliente.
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
      _disc := LEAST(GREATEST(NEW.discount_percentage, 0), COALESCE(_pending, 0), 30);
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
