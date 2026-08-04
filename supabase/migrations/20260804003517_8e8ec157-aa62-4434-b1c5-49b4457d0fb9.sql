-- 1) Prevent profile ownership hijacking via UPDATE
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
ON public.profiles
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins can update all profiles" ON public.profiles;
CREATE POLICY "Admins can update all profiles"
ON public.profiles
FOR UPDATE
TO authenticated
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 2) Server-side validation of payment amounts
CREATE OR REPLACE FUNCTION public.validate_payment_amount()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _expected numeric;
  _svc_id uuid;
  _custom numeric;
  _rp record;
BEGIN
  -- Admins may record arbitrary amounts (manual adjustments, refunds, etc.)
  IF auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
    RAISE EXCEPTION 'Monto de pago inválido';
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

  -- 5% tolerance for rounding / currency conversion
  IF NEW.amount < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El monto del pago no coincide con el precio del catálogo';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_payment_amount_trg ON public.payment_history;
CREATE TRIGGER validate_payment_amount_trg
BEFORE INSERT OR UPDATE ON public.payment_history
FOR EACH ROW EXECUTE FUNCTION public.validate_payment_amount();

-- 3) Restrict anon execution of sensitive SECURITY DEFINER function
REVOKE ALL ON FUNCTION public.get_subscription_credentials(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_subscription_credentials(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.validate_payment_amount() FROM anon, authenticated, public;