-- Permite valores decimales en el orden de despliegue dentro del juego
-- (ej. 1.5 para intercalar un producto entre el 1 y el 2 sin reordenar todo).
ALTER TABLE public.gaming_products
  ALTER COLUMN sort_order TYPE numeric USING sort_order::numeric,
  ALTER COLUMN sort_order SET DEFAULT 0;
