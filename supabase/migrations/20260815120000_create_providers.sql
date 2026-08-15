-- Tabla maestra de proveedores: un solo lugar para el precio real que cobra
-- el proveedor, en vez de teclearlo por cada fila de provider_costs.
CREATE TABLE IF NOT EXISTS public.providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES public.tenant_owners(user_id),
  name text NOT NULL,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  cost_per_account numeric NOT NULL DEFAULT 0,
  profiles_per_account integer NOT NULL DEFAULT 1,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_providers_service_id ON public.providers(service_id);

ALTER TABLE public.provider_costs
  ADD COLUMN IF NOT EXISTS provider_id uuid REFERENCES public.providers(id) ON DELETE SET NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.providers TO authenticated;
GRANT ALL ON public.providers TO service_role;

ALTER TABLE public.providers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage providers"
  ON public.providers FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER update_providers_updated_at
  BEFORE UPDATE ON public.providers
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- Mismo idioma que enforce_provider_costs_owner()/enforce_gaming_provider_costs_owner().
CREATE OR REPLACE FUNCTION public.enforce_providers_owner()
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

DROP TRIGGER IF EXISTS enforce_providers_owner_trg ON public.providers;
CREATE TRIGGER enforce_providers_owner_trg
  BEFORE INSERT OR UPDATE ON public.providers
  FOR EACH ROW EXECUTE FUNCTION public.enforce_providers_owner();

REVOKE EXECUTE ON FUNCTION public.enforce_providers_owner() FROM anon, authenticated, PUBLIC;

-- Propagación: cuando cambia el precio maestro del proveedor, se actualizan
-- en cascada todas las filas de provider_costs vinculadas (tipo='account'),
-- sin tener que editarlas una por una.
CREATE OR REPLACE FUNCTION public.sync_provider_costs_from_provider()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.provider_costs
  SET cost_per_account = NEW.cost_per_account,
      profiles_per_account = NEW.profiles_per_account
  WHERE provider_id = NEW.id
    AND tipo = 'account';
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_provider_costs_trg ON public.providers;
CREATE TRIGGER sync_provider_costs_trg
  AFTER UPDATE OF cost_per_account, profiles_per_account ON public.providers
  FOR EACH ROW EXECUTE FUNCTION public.sync_provider_costs_from_provider();

REVOKE EXECUTE ON FUNCTION public.sync_provider_costs_from_provider() FROM anon, authenticated, PUBLIC;

-- cost_per_profile nunca se escribe desde la app (confirmado: el payload de
-- guardado en ProviderCostsSection.tsx no la incluye) y no hay ninguna
-- migración ni vista/función versionada que dependa de su definición actual.
-- Se redefine como columna generada para que quede siempre en sincronía con
-- cost_per_account/profiles_per_account sin necesitar un trigger aparte,
-- sin importar si antes era una columna normal o ya generada.
ALTER TABLE public.provider_costs DROP COLUMN IF EXISTS cost_per_profile;
ALTER TABLE public.provider_costs
  ADD COLUMN cost_per_profile numeric GENERATED ALWAYS AS (
    CASE WHEN profiles_per_account > 0 THEN cost_per_account / profiles_per_account ELSE cost_per_account END
  ) STORED;
