-- Comparativa de precios para resellers: cada reseller guarda el precio con
-- el que revende cada servicio a sus propios clientes, para compararlo lado a
-- lado con el precio/costo que le configuramos nosotros, y luego copiar un
-- mensaje de catálogo con esos precios (aislado por reseller_id, sin owner_id,
-- mismo patrón que reseller_message_templates: es data 100% personal del
-- reseller, no algo que un admin necesite listar por tenant).
CREATE TABLE IF NOT EXISTS public.reseller_catalog_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  sale_price numeric NOT NULL CHECK (sale_price >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reseller_id, service_id)
);

ALTER TABLE public.reseller_catalog_prices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Resellers manage their own catalog prices" ON public.reseller_catalog_prices;
CREATE POLICY "Resellers manage their own catalog prices"
ON public.reseller_catalog_prices
FOR ALL
TO authenticated
USING (auth.uid() = reseller_id)
WITH CHECK (auth.uid() = reseller_id);

DROP TRIGGER IF EXISTS reseller_catalog_prices_set_updated_at ON public.reseller_catalog_prices;
CREATE TRIGGER reseller_catalog_prices_set_updated_at
BEFORE UPDATE ON public.reseller_catalog_prices
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Habilita el nuevo tipo de plantilla 'price_catalog' (mensaje de catálogo de
-- precios) en la tabla ya existente de plantillas personalizables por reseller.
ALTER TABLE public.reseller_message_templates
  DROP CONSTRAINT IF EXISTS reseller_message_templates_template_type_check;

ALTER TABLE public.reseller_message_templates
  ADD CONSTRAINT reseller_message_templates_template_type_check
  CHECK (template_type IN ('send_credentials', 'notify_renewal', 'notify_renewal_approved', 'price_catalog'));

NOTIFY pgrst, 'reload schema';
