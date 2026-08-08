-- Pedido de recarga gaming — equivalente a `subscriptions` pero sin
-- vigencia/renovación/credenciales: se entrega una sola vez a un Player ID
-- externo y el ciclo de vida termina en 'delivered' o 'rejected'.
CREATE TABLE IF NOT EXISTS public.gaming_topup_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES public.tenant_owners(user_id),
  user_id uuid NOT NULL,
  gaming_product_id uuid REFERENCES public.gaming_products(id),
  product_name text NOT NULL,
  player_id text NOT NULL,
  server_id text,
  quantity integer NOT NULL DEFAULT 1,
  unit_price numeric NOT NULL DEFAULT 0,
  custom_price numeric,
  reseller_sale_price numeric,
  status text NOT NULL DEFAULT 'pending_approval',
  client_phone text,
  receipt_url text,
  order_code text,
  admin_notes text,
  delivered_at timestamptz,
  delivered_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gaming_topup_orders_status_check
    CHECK (status IN ('pending_approval', 'processing', 'delivered', 'rejected'))
);

CREATE INDEX IF NOT EXISTS idx_gaming_topup_orders_user_id ON public.gaming_topup_orders(user_id);
CREATE INDEX IF NOT EXISTS idx_gaming_topup_orders_status ON public.gaming_topup_orders(status);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.gaming_topup_orders TO authenticated;
GRANT ALL ON public.gaming_topup_orders TO service_role;

ALTER TABLE public.gaming_topup_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own gaming topup orders"
  ON public.gaming_topup_orders FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can create own gaming topup orders"
  ON public.gaming_topup_orders FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can manage all gaming topup orders"
  ON public.gaming_topup_orders FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER update_gaming_topup_orders_updated_at
  BEFORE UPDATE ON public.gaming_topup_orders
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- Nota: a diferencia de gaming_products/gaming_provider_costs (tablas que
-- solo toca el admin, donde owner_id = auth.uid() de quien las crea tiene
-- sentido), gaming_topup_orders lo crea el CLIENTE al comprar. Igual que
-- subscriptions hoy, owner_id queda sin fijar automáticamente por trigger
-- para no terminar identificando al comprador como si fuera el dueño del
-- negocio; se puede derivar de gaming_products.owner_id desde la app cuando
-- el multi-tenant real lo requiera.
ALTER PUBLICATION supabase_realtime ADD TABLE public.gaming_topup_orders;
