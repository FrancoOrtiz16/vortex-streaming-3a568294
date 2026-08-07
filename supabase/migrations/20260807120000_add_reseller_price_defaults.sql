-- Tabla de precios globales para resellers: un único precio/descuento por
-- servicio que se aplica a TODOS los resellers desde un solo lugar.
CREATE TABLE IF NOT EXISTS public.reseller_price_defaults (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  service_id UUID NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  custom_price NUMERIC,
  discount_percent NUMERIC,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (service_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.reseller_price_defaults TO authenticated;
GRANT ALL ON public.reseller_price_defaults TO service_role;

ALTER TABLE public.reseller_price_defaults ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage reseller price defaults"
ON public.reseller_price_defaults FOR ALL
TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
