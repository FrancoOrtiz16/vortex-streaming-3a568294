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
  _promo_reward numeric;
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

    IF NEW.promo_code_id IS NOT NULL THEN
      SELECT reward_percentage INTO _promo_reward
      FROM public.promo_codes
      WHERE id = NEW.promo_code_id AND is_active = true;
      _allowed_discount := GREATEST(_allowed_discount, COALESCE(_promo_reward, 0));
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

DROP TRIGGER IF EXISTS enforce_gaming_topup_price_ins ON public.gaming_topup_orders;
CREATE TRIGGER enforce_gaming_topup_price_ins
BEFORE INSERT ON public.gaming_topup_orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_gaming_topup_price();

DROP TRIGGER IF EXISTS enforce_gaming_topup_price_upd ON public.gaming_topup_orders;
CREATE TRIGGER enforce_gaming_topup_price_upd
BEFORE UPDATE OF unit_price, custom_price, quantity, gaming_product_id, discount_percentage, promo_code_id
ON public.gaming_topup_orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_gaming_topup_price();