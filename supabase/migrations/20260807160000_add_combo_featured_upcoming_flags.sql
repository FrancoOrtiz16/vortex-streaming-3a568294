ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_upcoming boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.services.is_featured IS 'Indica si el combo debe mostrarse en la zona destacada de la landing.';
COMMENT ON COLUMN public.services.is_upcoming IS 'Indica si el combo debe mostrarse como "Próximamente" en la zona destacada de la landing.';
