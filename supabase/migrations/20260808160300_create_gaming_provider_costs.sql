-- Costeo de recargas gaming: modelo 1:1 por unidad (lo que cuesta comprarle
-- el paquete al proveedor mayorista), sin la complejidad de cuentas/perfiles
-- compartidos de provider_costs (streaming).
CREATE TABLE IF NOT EXISTS public.gaming_provider_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES public.tenant_owners(user_id),
  gaming_product_id uuid NOT NULL REFERENCES public.gaming_products(id) ON DELETE CASCADE,
  cost_per_unit numeric NOT NULL DEFAULT 0,
  linked_order_id uuid REFERENCES public.gaming_topup_orders(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gaming_provider_costs_product ON public.gaming_provider_costs(gaming_product_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.gaming_provider_costs TO authenticated;
GRANT ALL ON public.gaming_provider_costs TO service_role;

ALTER TABLE public.gaming_provider_costs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage gaming provider costs"
  ON public.gaming_provider_costs FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER update_gaming_provider_costs_updated_at
  BEFORE UPDATE ON public.gaming_provider_costs
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

CREATE OR REPLACE FUNCTION public.enforce_gaming_provider_costs_owner()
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

DROP TRIGGER IF EXISTS enforce_gaming_provider_costs_owner_trg ON public.gaming_provider_costs;
CREATE TRIGGER enforce_gaming_provider_costs_owner_trg
  BEFORE INSERT OR UPDATE ON public.gaming_provider_costs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_gaming_provider_costs_owner();

REVOKE EXECUTE ON FUNCTION public.enforce_gaming_provider_costs_owner() FROM anon, authenticated, PUBLIC;
