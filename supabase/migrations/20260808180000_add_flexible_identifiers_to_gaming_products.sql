-- Distintos juegos piden combinaciones distintas de datos al cliente:
-- algunos solo Email (League of Legends, EA Games), otros User ID + Email
-- (Free Fire, PUBG, Blood Strike, etc.), otros User ID + Zone ID + Email
-- (Mobile Legends, Magic Chess). El modelo anterior asumía Player ID
-- siempre obligatorio y solo un campo extra opcional ("servidor").
-- Se generaliza con tres flags independientes por producto.

ALTER TABLE public.gaming_products
  ADD COLUMN IF NOT EXISTS requires_player_id boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS requires_email boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS server_id_label text NOT NULL DEFAULT 'ID de Servidor';

-- player_id deja de ser obligatorio a nivel de fila: hay juegos que solo
-- piden email (ej. League of Legends, EA Games).
ALTER TABLE public.gaming_topup_orders
  ALTER COLUMN player_id DROP NOT NULL;

ALTER TABLE public.gaming_topup_orders
  ADD COLUMN IF NOT EXISTS email text;

-- Free Fire y PUBG Mobile (ya sembrados) también requieren correo según
-- el proveedor mayorista real.
UPDATE public.gaming_products
SET requires_email = true
WHERE game_name IN ('Free Fire', 'PUBG Mobile');

-- Entradas de referencia (inactivas) para los juegos y gift cards que el
-- usuario va a vender, ya con la combinación correcta de campos
-- requeridos. Quedan is_available=false hasta que se les cargue una
-- denominación y precio reales desde el panel (Catálogo Gaming).
INSERT INTO public.gaming_products
  (game_name, package_name, price, requires_player_id, player_id_label, requires_server_id, server_id_label, requires_email, is_available, sort_order)
VALUES
  ('Blood Strike', 'Configura tu primer paquete', 0, true, 'User ID', false, 'ID de Servidor', true, false, 10),
  ('Mobile Legends', 'Configura tu primer paquete', 0, true, 'User ID', true, 'Zone ID', true, false, 11),
  ('Arena Breakout', 'Configura tu primer paquete', 0, true, 'Player ID', false, 'ID de Servidor', true, false, 12),
  ('League of Legends', 'Configura tu primer paquete', 0, false, 'Player ID', false, 'ID de Servidor', true, false, 13),
  ('Valorant Points', 'Configura tu primer paquete', 0, false, 'Player ID', false, 'ID de Servidor', true, false, 14),
  ('Marvel Rivals', 'Configura tu primer paquete', 0, true, 'User ID', false, 'ID de Servidor', true, false, 15),
  ('Honor Of Kings', 'Configura tu primer paquete', 0, true, 'UID', false, 'ID de Servidor', true, false, 16),
  ('Magic Chess', 'Configura tu primer paquete', 0, true, 'User ID', true, 'Zone ID', true, false, 17),
  ('Delta Force', 'Configura tu primer paquete', 0, true, 'User ID', false, 'ID de Servidor', true, false, 18),
  ('Arena Breakout Infinite', 'Configura tu primer paquete', 0, true, 'User ID', false, 'ID de Servidor', true, false, 19),
  ('Lords Mobile', 'Configura tu primer paquete', 0, true, 'User ID', false, 'ID de Servidor', true, false, 20),
  ('EA Games', 'Configura tu primer paquete', 0, false, 'Player ID', false, 'ID de Servidor', true, false, 21),
  ('Google Play', 'Configura tu primera denominación', 0, false, 'Player ID', false, 'ID de Servidor', true, false, 30),
  ('Steam', 'Configura tu primera denominación', 0, false, 'Player ID', false, 'ID de Servidor', true, false, 31),
  ('Amazon', 'Configura tu primera denominación', 0, false, 'Player ID', false, 'ID de Servidor', true, false, 32);
