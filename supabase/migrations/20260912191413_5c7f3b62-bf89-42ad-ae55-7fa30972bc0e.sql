CREATE OR REPLACE FUNCTION public.validate_gaming_topup_price()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _base numeric;
  _expected numeric;
  _claimed numeric;
  _is_reseller boolean;
  _rp record;
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.gaming_product_id IS NULL THEN
    RAISE EXCEPTION 'El pedido debe referenciar un producto del catálogo';
  END IF;

  SELECT price INTO _base FROM public.gaming_products WHERE id = NEW.gaming_product_id;
  IF _base IS NULL THEN
    RAISE EXCEPTION 'Producto de recarga inexistente';
  END IF;

  _expected := _base;
  _is_reseller := public.has_role(NEW.user_id, 'reseller');

  IF _is_reseller THEN
    SELECT custom_price, discount_percent INTO _rp
    FROM public.gaming_reseller_prices
    WHERE reseller_id = NEW.user_id AND gaming_product_id = NEW.gaming_product_id
    LIMIT 1;

    IF FOUND THEN
      IF _rp.custom_price IS NOT NULL THEN
        _expected := _rp.custom_price;
      ELSIF _rp.discount_percent IS NOT NULL THEN
        _expected := _base * (1 - _rp.discount_percent / 100.0);
      END IF;
    END IF;
  ELSIF NEW.discount_percentage IS NOT NULL AND NEW.discount_percentage > 0 THEN
    IF NEW.discount_percentage > 100 THEN
      RAISE EXCEPTION 'Descuento inválido';
    END IF;
    _expected := _base * (1 - NEW.discount_percentage / 100.0);
  END IF;

  -- Se valida el MENOR de los dos precios declarados: antes se usaba
  -- COALESCE(custom_price, unit_price), así que un unit_price manipulado
  -- podía pasar si custom_price venía correcto.
  _claimed := LEAST(COALESCE(NEW.custom_price, NEW.unit_price), COALESCE(NEW.unit_price, NEW.custom_price));

  IF _claimed IS NULL OR _claimed < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El precio del pedido no coincide con el precio del catálogo';
  END IF;

  IF COALESCE(NEW.quantity, 0) < 1 THEN
    RAISE EXCEPTION 'Cantidad inválida';
  END IF;

  RETURN NEW;
END;
$function$;