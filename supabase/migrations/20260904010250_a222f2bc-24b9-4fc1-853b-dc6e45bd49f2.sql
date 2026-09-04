CREATE OR REPLACE FUNCTION public.validate_payment_amount()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _expected numeric;
  _svc_id uuid;
  _custom numeric;
  _rp record;
  _go record;
BEGIN
  IF auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
    RAISE EXCEPTION 'Monto de pago inválido';
  END IF;

  IF NEW.gaming_order_id IS NOT NULL THEN
    SELECT user_id, unit_price, custom_price, quantity INTO _go
    FROM public.gaming_topup_orders WHERE id = NEW.gaming_order_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pedido de recarga inexistente';
    END IF;
    -- Un pago de recarga solo puede registrarse contra el pedido del propio usuario.
    IF _go.user_id IS DISTINCT FROM NEW.user_id THEN
      RAISE EXCEPTION 'El pago no corresponde a un pedido propio';
    END IF;
    _expected := COALESCE(_go.custom_price, _go.unit_price) * GREATEST(COALESCE(_go.quantity, 1), 1);
    IF NEW.amount < (_expected * 0.95) - 0.01 THEN
      RAISE EXCEPTION 'El monto del pago no coincide con el precio del catálogo';
    END IF;
    IF NEW.amount > (_expected * 1.05) + 0.01 THEN
      RAISE EXCEPTION 'El monto del pago excede el precio del pedido';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.subscription_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT s.service_id, s.custom_price INTO _svc_id, _custom
  FROM public.subscriptions s
  WHERE s.id = NEW.subscription_id;

  IF _svc_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT sv.price INTO _expected FROM public.services sv WHERE sv.id = _svc_id;
  IF _expected IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT custom_price, discount_percent INTO _rp
  FROM public.reseller_prices
  WHERE reseller_id = NEW.user_id AND service_id = _svc_id
  LIMIT 1;

  IF FOUND THEN
    IF _rp.custom_price IS NOT NULL THEN
      _expected := _rp.custom_price;
    ELSIF _rp.discount_percent IS NOT NULL THEN
      _expected := _expected * (1 - _rp.discount_percent / 100.0);
    END IF;
  ELSIF _custom IS NOT NULL AND _custom > 0 THEN
    _expected := _custom;
  END IF;

  IF NEW.amount < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El monto del pago no coincide con el precio del catálogo';
  END IF;

  RETURN NEW;
END;
$function$;