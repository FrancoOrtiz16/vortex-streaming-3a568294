-- Los logos del catálogo gaming se muestran a un tamaño fijo, igual que
-- pasaba con los servicios de streaming antes de existir services.image_scale.
-- Se añade el mismo control por producto para poder agrandar/achicar el logo
-- que ve el cliente en la tienda (tarjetas y diálogo de recarga).
ALTER TABLE public.gaming_products
  ADD COLUMN IF NOT EXISTS image_scale integer NOT NULL DEFAULT 100;
