
-- 1. profiles: freeze moderation/verification fields for non-admins
CREATE OR REPLACE FUNCTION public.prevent_profile_privileged_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') OR public.is_super_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  NEW.is_active := OLD.is_active;
  NEW.is_verified := OLD.is_verified;
  NEW.verificado := OLD.verificado;
  NEW.pending_discount_percentage := OLD.pending_discount_percentage;
  NEW.pending_discount_updated_at := OLD.pending_discount_updated_at;
  NEW.user_id := OLD.user_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_profile_privileged_self_update ON public.profiles;
CREATE TRIGGER prevent_profile_privileged_self_update
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_privileged_self_update();

-- 2. subscriptions: non-admins may only request (never approve) changes
CREATE OR REPLACE FUNCTION public.prevent_subscription_sensitive_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  NEW.service_id := OLD.service_id;
  NEW.service_name := OLD.service_name;
  NEW.user_id := OLD.user_id;
  NEW.credential_email := OLD.credential_email;
  NEW.credential_password := OLD.credential_password;
  NEW.profile_name := OLD.profile_name;
  NEW.profile_pin := OLD.profile_pin;
  NEW.provider_account_id := OLD.provider_account_id;
  NEW.custom_price := OLD.custom_price;
  NEW.reseller_sale_price := OLD.reseller_sale_price;
  NEW.discount_percentage := OLD.discount_percentage;
  NEW.promo_code_id := OLD.promo_code_id;
  NEW.duration_days := OLD.duration_days;
  NEW.next_renewal := OLD.next_renewal;
  NEW.last_renewal := OLD.last_renewal;
  NEW.reposicion_started_at := OLD.reposicion_started_at;
  NEW.subscription_code := OLD.subscription_code;

  -- A customer can only put their own subscription into a "requested" state;
  -- only an admin can activate/confirm it.
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status NOT IN ('pending_approval', 'cancelled', 'renewal_requested') THEN
    NEW.status := OLD.status;
  END IF;

  RETURN NEW;
END;
$$;

-- 3. gaming_topup_orders: tenant ownership enforced on insert
DROP TRIGGER IF EXISTS enforce_gaming_topup_orders_owner ON public.gaming_topup_orders;
CREATE TRIGGER enforce_gaming_topup_orders_owner
BEFORE INSERT OR UPDATE ON public.gaming_topup_orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_owner();

DROP POLICY IF EXISTS "Users can create own gaming topup orders" ON public.gaming_topup_orders;
CREATE POLICY "Users can create own gaming topup orders"
ON public.gaming_topup_orders FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id AND owner_id = public.current_tenant_owner());

-- 4. gaming_topup_orders: server-side price validation
CREATE OR REPLACE FUNCTION public.validate_gaming_topup_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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

  _claimed := COALESCE(NEW.custom_price, NEW.unit_price);
  IF _claimed IS NULL OR _claimed < (_expected * 0.95) - 0.01 THEN
    RAISE EXCEPTION 'El precio del pedido no coincide con el precio del catálogo';
  END IF;

  IF COALESCE(NEW.quantity, 0) < 1 THEN
    RAISE EXCEPTION 'Cantidad inválida';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_gaming_topup_price ON public.gaming_topup_orders;
CREATE TRIGGER validate_gaming_topup_price
BEFORE INSERT OR UPDATE ON public.gaming_topup_orders
FOR EACH ROW EXECUTE FUNCTION public.validate_gaming_topup_price();

-- 5. payment_history: also validate amounts tied to gaming orders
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
  _go record;
BEGIN
  IF auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
    RAISE EXCEPTION 'Monto de pago inválido';
  END IF;

  IF NEW.gaming_order_id IS NOT NULL THEN
    SELECT unit_price, custom_price, quantity INTO _go
    FROM public.gaming_topup_orders WHERE id = NEW.gaming_order_id;
    IF NOT FOUND THEN
      RETURN NEW;
    END IF;
    _expected := COALESCE(_go.custom_price, _go.unit_price) * GREATEST(COALESCE(_go.quantity, 1), 1);
    IF NEW.amount < (_expected * 0.95) - 0.01 THEN
      RAISE EXCEPTION 'El monto del pago no coincide con el precio del catálogo';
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
$$;
