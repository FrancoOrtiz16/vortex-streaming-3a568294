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
  _reward numeric;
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

  -- Un descuento solo vale si viene de un código promocional activo.
  IF NEW.promo_code_id IS NOT NULL AND COALESCE(NEW.discount_percentage, 0) > 0 THEN
    SELECT reward_percentage INTO _reward
    FROM public.promo_codes
    WHERE id = NEW.promo_code_id AND is_active = true;
    IF _reward IS NOT NULL THEN
      _disc := LEAST(GREATEST(NEW.discount_percentage, 0), GREATEST(_reward, 0));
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

DROP TRIGGER IF EXISTS enforce_subscription_price_on_insert_trg ON public.subscriptions;
CREATE TRIGGER enforce_subscription_price_on_insert_trg
BEFORE INSERT ON public.subscriptions
FOR EACH ROW EXECUTE FUNCTION public.enforce_subscription_price_on_insert();