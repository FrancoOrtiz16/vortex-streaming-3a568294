-- Precio de venta propio del reseller para el catálogo de recargas gaming,
-- análogo a `reseller_catalog_prices` (usado por la comparativa de precios
-- de streaming en /reseller/precios) pero para /reseller/precios-gaming.
CREATE TABLE IF NOT EXISTS public.gaming_reseller_catalog_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_id uuid NOT NULL,
  gaming_product_id uuid NOT NULL REFERENCES public.gaming_products(id) ON DELETE CASCADE,
  sale_price numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reseller_id, gaming_product_id)
);

ALTER TABLE public.gaming_reseller_catalog_prices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Resellers manage their own gaming catalog prices"
  ON public.gaming_reseller_catalog_prices
  FOR ALL
  USING (reseller_id = auth.uid())
  WITH CHECK (reseller_id = auth.uid());

CREATE POLICY "Admins manage all gaming catalog prices"
  ON public.gaming_reseller_catalog_prices
  FOR ALL
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER set_gaming_reseller_catalog_prices_updated_at
  BEFORE UPDATE ON public.gaming_reseller_catalog_prices
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();
