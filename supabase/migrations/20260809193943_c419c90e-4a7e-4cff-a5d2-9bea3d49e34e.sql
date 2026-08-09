
CREATE OR REPLACE FUNCTION public.current_tenant_owner()
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT p.owner_id FROM public.profiles p WHERE p.user_id = auth.uid() LIMIT 1),
    public.get_default_tenant_owner()
  );
$$;

REVOKE ALL ON FUNCTION public.current_tenant_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_tenant_owner() TO authenticated, service_role;

-- Generic owner enforcement trigger
CREATE OR REPLACE FUNCTION public.enforce_tenant_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') OR public.is_super_admin(auth.uid()) THEN
    IF TG_OP = 'INSERT' THEN
      NEW.owner_id := COALESCE(NEW.owner_id, public.current_tenant_owner());
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.owner_id := public.current_tenant_owner();
  ELSE
    NEW.owner_id := OLD.owner_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_tenant_owner_trg ON public.orders;
CREATE TRIGGER enforce_tenant_owner_trg
BEFORE INSERT OR UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_owner();

DROP TRIGGER IF EXISTS enforce_tenant_owner_trg ON public.profiles;
CREATE TRIGGER enforce_tenant_owner_trg
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_owner();

DROP TRIGGER IF EXISTS enforce_tenant_owner_trg ON public.subscriptions;
CREATE TRIGGER enforce_tenant_owner_trg
BEFORE INSERT OR UPDATE ON public.subscriptions
FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_owner();

-- Policy-level enforcement
DROP POLICY IF EXISTS "Authenticated users can create orders" ON public.orders;
CREATE POLICY "Authenticated users can create orders"
ON public.orders FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id AND user_id IS NOT NULL AND owner_id = public.current_tenant_owner());

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
ON public.profiles FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id AND owner_id = public.current_tenant_owner());

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
ON public.profiles FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id AND owner_id = public.current_tenant_owner());

DROP POLICY IF EXISTS "Users can insert own subscriptions" ON public.subscriptions;
CREATE POLICY "Users can insert own subscriptions"
ON public.subscriptions FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id AND owner_id = public.current_tenant_owner());

DROP POLICY IF EXISTS "Users can update own subscriptions" ON public.subscriptions;
CREATE POLICY "Users can update own subscriptions"
ON public.subscriptions FOR UPDATE TO authenticated
USING (auth.uid() = user_id AND owner_id = public.current_tenant_owner())
WITH CHECK (auth.uid() = user_id AND owner_id = public.current_tenant_owner());

-- Reseller price defaults scoped to reseller's tenant
DROP POLICY IF EXISTS "Resellers can view reseller price defaults" ON public.reseller_price_defaults;
CREATE POLICY "Resellers can view reseller price defaults"
ON public.reseller_price_defaults FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'reseller')
  AND EXISTS (
    SELECT 1 FROM public.services s
    WHERE s.id = reseller_price_defaults.service_id
      AND s.owner_id = public.current_tenant_owner()
  )
);

DROP POLICY IF EXISTS "Resellers can view gaming reseller price defaults" ON public.gaming_reseller_price_defaults;
CREATE POLICY "Resellers can view gaming reseller price defaults"
ON public.gaming_reseller_price_defaults FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'reseller')
  AND EXISTS (
    SELECT 1 FROM public.gaming_products gp
    WHERE gp.id = gaming_reseller_price_defaults.gaming_product_id
      AND gp.owner_id = public.current_tenant_owner()
  )
);
