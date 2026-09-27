-- Color de tarjeta para recargas gaming y gift cards.
--
-- Mismo ajuste que ya tenía streaming (`services.color` /
-- `services.secondary_color`, Admin → Inventario): el admin elige un color
-- (y opcionalmente un segundo para degradado) y la tarjeta de la tienda se
-- pinta con ese tinte en vez del estilo automático por nombre de juego
-- (getServiceStyles en src/lib/serviceStyles.ts). Las tarjetas de gaming se
-- agrupan por `game_name`, así que el panel replica el color en todas las
-- denominaciones del mismo juego.
--
-- No toca precios: ningún trigger de validación (enforce_gaming_topup_price,
-- validate_order_total) ni política RLS lee estas columnas; la política de
-- UPDATE del admin sobre gaming_products ya cubre columnas nuevas.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

ALTER TABLE public.gaming_products
  ADD COLUMN IF NOT EXISTS color text,
  ADD COLUMN IF NOT EXISTS secondary_color text;

COMMENT ON COLUMN public.gaming_products.color IS
  'Color de la tarjeta en la tienda (hex, ej. #ff6600). NULL = estilo automático por nombre de juego.';
COMMENT ON COLUMN public.gaming_products.secondary_color IS
  'Segundo color opcional: la tarjeta se pinta en degradado entre color y secondary_color.';
