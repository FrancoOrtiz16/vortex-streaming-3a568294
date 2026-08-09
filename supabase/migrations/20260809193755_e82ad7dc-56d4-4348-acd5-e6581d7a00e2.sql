DROP VIEW IF EXISTS public.provider_stock;

DROP POLICY IF EXISTS "Admins manage tenant owners" ON public.tenant_owners;
CREATE POLICY "Admins manage tenant owners"
ON public.tenant_owners FOR ALL TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Users can view own tenant owner row"
ON public.tenant_owners FOR SELECT TO authenticated
USING (user_id = auth.uid());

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
  NEW.custom_price := OLD.custom_price;
  NEW.reseller_sale_price := OLD.reseller_sale_price;
  NEW.duration_days := OLD.duration_days;
  NEW.next_renewal := OLD.next_renewal;
  NEW.last_renewal := OLD.last_renewal;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_subscription_sensitive_self_update_trg ON public.subscriptions;
CREATE TRIGGER prevent_subscription_sensitive_self_update_trg
BEFORE UPDATE ON public.subscriptions
FOR EACH ROW EXECUTE FUNCTION public.prevent_subscription_sensitive_self_update();