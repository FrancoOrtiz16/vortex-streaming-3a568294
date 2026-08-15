-- Analítica de visitas (qué página, cuándo y qué acción) + carritos abandonados.
-- Sigue el mismo patrón de RLS que el resto del proyecto: has_role(admin) para
-- lectura, y el trigger genérico enforce_tenant_owner() (ya usado en
-- orders/profiles/subscriptions) para poblar owner_id.

CREATE TABLE IF NOT EXISTS public.page_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES public.tenant_owners(user_id),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  session_id text NOT NULL,
  event_type text NOT NULL DEFAULT 'page_view' CHECK (event_type IN ('page_view', 'action')),
  path text NOT NULL,
  label text,
  metadata jsonb,
  referrer text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_page_events_created_at ON public.page_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_events_user_id ON public.page_events(user_id);
CREATE INDEX IF NOT EXISTS idx_page_events_session_id ON public.page_events(session_id);

GRANT INSERT ON public.page_events TO anon, authenticated;
GRANT SELECT ON public.page_events TO authenticated;
GRANT ALL ON public.page_events TO service_role;

ALTER TABLE public.page_events ENABLE ROW LEVEL SECURITY;

-- Visitantes (logueados o anónimos) pueden registrar sus propios eventos,
-- pero no pueden suplantar el user_id de otra persona.
CREATE POLICY "Anyone can insert their own page events"
  ON public.page_events FOR INSERT
  TO anon, authenticated
  WITH CHECK (user_id IS NULL OR user_id = auth.uid());

CREATE POLICY "Admins can view page events"
  ON public.page_events FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can delete page events"
  ON public.page_events FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

DROP TRIGGER IF EXISTS enforce_page_events_owner_trg ON public.page_events;
CREATE TRIGGER enforce_page_events_owner_trg
  BEFORE INSERT ON public.page_events
  FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_owner();

-- Carrito del cliente reflejado en el servidor (hoy vive solo en localStorage,
-- ver src/store/cartStore.ts) para poder ver "carritos sin completar" desde el admin.
CREATE TABLE IF NOT EXISTS public.cart_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES public.tenant_owners(user_id),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);

CREATE INDEX IF NOT EXISTS idx_cart_snapshots_updated_at ON public.cart_snapshots(updated_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.cart_snapshots TO authenticated;
GRANT ALL ON public.cart_snapshots TO service_role;

ALTER TABLE public.cart_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their own cart snapshot"
  ON public.cart_snapshots FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can view cart snapshots"
  ON public.cart_snapshots FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can delete cart snapshots"
  ON public.cart_snapshots FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

DROP TRIGGER IF EXISTS update_cart_snapshots_updated_at ON public.cart_snapshots;
CREATE TRIGGER update_cart_snapshots_updated_at
  BEFORE UPDATE ON public.cart_snapshots
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS enforce_cart_snapshots_owner_trg ON public.cart_snapshots;
CREATE TRIGGER enforce_cart_snapshots_owner_trg
  BEFORE INSERT OR UPDATE ON public.cart_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.enforce_tenant_owner();

-- Vista de lectura para el panel admin: solo carritos con contenido, con datos
-- del cliente y si ya hubo una compra (orders) después del último cambio del carrito.
-- security_invoker hace que respete el RLS de cart_snapshots/profiles/orders del
-- usuario que consulta (o sea, solo admins ven filas de otros usuarios).
CREATE OR REPLACE VIEW public.abandoned_carts_view
WITH (security_invoker = true) AS
SELECT
  cs.id,
  cs.user_id,
  cs.items,
  jsonb_array_length(cs.items) AS items_count,
  cs.subtotal,
  cs.created_at,
  cs.updated_at,
  p.display_name,
  p.email,
  p.phone,
  EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.user_id = cs.user_id AND o.created_at >= cs.updated_at
  ) AS converted
FROM public.cart_snapshots cs
LEFT JOIN public.profiles p ON p.user_id = cs.user_id
WHERE jsonb_array_length(cs.items) > 0;

GRANT SELECT ON public.abandoned_carts_view TO authenticated;
