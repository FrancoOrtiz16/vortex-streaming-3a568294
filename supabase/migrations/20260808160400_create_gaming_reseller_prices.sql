-- Precios de reseller para recargas gaming: mismo patrón que
-- reseller_prices/reseller_price_defaults (streaming), apuntando a
-- gaming_product_id en vez de service_id.
CREATE TABLE IF NOT EXISTS public.gaming_reseller_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES public.tenant_owners(user_id),
  reseller_id uuid NOT NULL,
  gaming_product_id uuid NOT NULL REFERENCES public.gaming_products(id) ON DELETE CASCADE,
  custom_price numeric,
  discount_percent numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reseller_id, gaming_product_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.gaming_reseller_prices TO authenticated;
GRANT ALL ON public.gaming_reseller_prices TO service_role;

ALTER TABLE public.gaming_reseller_prices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Resellers can view own gaming reseller prices"
  ON public.gaming_reseller_prices FOR SELECT
  TO authenticated
  USING (auth.uid() = reseller_id);

CREATE POLICY "Admins can manage gaming reseller prices"
  ON public.gaming_reseller_prices FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER update_gaming_reseller_prices_updated_at
  BEFORE UPDATE ON public.gaming_reseller_prices
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

CREATE OR REPLACE FUNCTION public.enforce_gaming_reseller_prices_owner()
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

DROP TRIGGER IF EXISTS enforce_gaming_reseller_prices_owner_trg ON public.gaming_reseller_prices;
CREATE TRIGGER enforce_gaming_reseller_prices_owner_trg
  BEFORE INSERT OR UPDATE ON public.gaming_reseller_prices
  FOR EACH ROW EXECUTE FUNCTION public.enforce_gaming_reseller_prices_owner();

REVOKE EXECUTE ON FUNCTION public.enforce_gaming_reseller_prices_owner() FROM anon, authenticated, PUBLIC;

-- Precios globales sugeridos por producto, aplicables a todos los
-- revendedores desde un solo lugar (igual que reseller_price_defaults).
CREATE TABLE IF NOT EXISTS public.gaming_reseller_price_defaults (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gaming_product_id uuid NOT NULL REFERENCES public.gaming_products(id) ON DELETE CASCADE,
  custom_price numeric,
  discount_percent numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (gaming_product_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.gaming_reseller_price_defaults TO authenticated;
GRANT ALL ON public.gaming_reseller_price_defaults TO service_role;

ALTER TABLE public.gaming_reseller_price_defaults ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage gaming reseller price defaults"
  ON public.gaming_reseller_price_defaults FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Resellers can view gaming reseller price defaults"
  ON public.gaming_reseller_price_defaults FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'reseller'::app_role));

CREATE TRIGGER update_gaming_reseller_price_defaults_updated_at
  BEFORE UPDATE ON public.gaming_reseller_price_defaults
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();
