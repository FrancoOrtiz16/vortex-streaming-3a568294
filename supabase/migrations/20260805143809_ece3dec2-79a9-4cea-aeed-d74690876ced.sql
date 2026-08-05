CREATE OR REPLACE FUNCTION public.enforce_provider_costs_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF public.is_super_admin(auth.uid()) THEN
    NEW.owner_id := COALESCE(NEW.owner_id, auth.uid());
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.owner_id := auth.uid();
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.owner_id := OLD.owner_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_provider_costs_owner_trg ON public.provider_costs;
CREATE TRIGGER enforce_provider_costs_owner_trg
BEFORE INSERT OR UPDATE ON public.provider_costs
FOR EACH ROW EXECUTE FUNCTION public.enforce_provider_costs_owner();

REVOKE EXECUTE ON FUNCTION public.enforce_provider_costs_owner() FROM anon, authenticated, PUBLIC;