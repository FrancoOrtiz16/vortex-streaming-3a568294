-- Catálogo de recargas gaming (Free Fire, PUBG Mobile, Roblox, etc).
-- Producto distinto a `services`: no tiene duración/vigencia, se identifica
-- por juego + denominación, y se entrega una sola vez a un Player ID externo.
CREATE TABLE IF NOT EXISTS public.gaming_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES public.tenant_owners(user_id),
  game_name text NOT NULL,
  package_name text NOT NULL,
  denomination_amount numeric,
  price numeric NOT NULL DEFAULT 0,
  requires_server_id boolean NOT NULL DEFAULT false,
  player_id_label text NOT NULL DEFAULT 'Player ID',
  image_url text,
  badge text,
  sort_order integer NOT NULL DEFAULT 0,
  is_available boolean NOT NULL DEFAULT true,
  is_featured boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.gaming_products TO authenticated;
GRANT SELECT ON public.gaming_products TO anon;
GRANT ALL ON public.gaming_products TO service_role;

ALTER TABLE public.gaming_products ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view available gaming products"
  ON public.gaming_products FOR SELECT
  TO public
  USING (is_available = true);

CREATE POLICY "Admins can manage gaming products"
  ON public.gaming_products FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER update_gaming_products_updated_at
  BEFORE UPDATE ON public.gaming_products
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- Mismo patrón multi-tenant que provider_costs: owner_id = dueño del
-- negocio que creó la fila, fijado automáticamente (no editable por el
-- cliente vía API).
CREATE OR REPLACE FUNCTION public.enforce_gaming_products_owner()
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

DROP TRIGGER IF EXISTS enforce_gaming_products_owner_trg ON public.gaming_products;
CREATE TRIGGER enforce_gaming_products_owner_trg
  BEFORE INSERT OR UPDATE ON public.gaming_products
  FOR EACH ROW EXECUTE FUNCTION public.enforce_gaming_products_owner();

REVOKE EXECUTE ON FUNCTION public.enforce_gaming_products_owner() FROM anon, authenticated, PUBLIC;

ALTER PUBLICATION supabase_realtime ADD TABLE public.gaming_products;

-- Catálogo inicial de ejemplo, inactivo hasta que el admin revise precios
-- reales y lo publique desde el panel (Catálogo Gaming).
INSERT INTO public.gaming_products (game_name, package_name, denomination_amount, price, requires_server_id, player_id_label, is_available, sort_order)
VALUES
  ('Free Fire', '100 Diamantes', 100, 1.50, false, 'Player ID (UID)', false, 1),
  ('Free Fire', '310 Diamantes', 310, 4.00, false, 'Player ID (UID)', false, 2),
  ('Free Fire', '520 Diamantes', 520, 6.50, false, 'Player ID (UID)', false, 3),
  ('PUBG Mobile', '60 UC', 60, 1.20, false, 'Player ID', false, 4),
  ('PUBG Mobile', '325 UC', 325, 5.50, false, 'Player ID', false, 5),
  ('PUBG Mobile', '660 UC', 660, 10.50, false, 'Player ID', false, 6),
  ('Roblox', '400 Robux', 400, 5.00, false, 'Usuario de Roblox', false, 7),
  ('Roblox', '800 Robux', 800, 9.50, false, 'Usuario de Roblox', false, 8),
  ('Roblox', '1700 Robux', 1700, 18.50, false, 'Usuario de Roblox', false, 9);
