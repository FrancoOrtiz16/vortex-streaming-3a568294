-- ComboStockSection.tsx se suscribe a postgres_changes de combo_items y
-- provider_accounts (ver commit "Refresca Stock de Combos en tiempo real"),
-- pero esas dos tablas nunca se agregaron a la publicación supabase_realtime
-- (solo public.services lo está, desde 20260325121913_...sql). Sin esto la
-- suscripción se conecta pero nunca recibe eventos: agregar/quitar un
-- servicio incluido en un combo (combo_items) o cambiar el stock de una
-- cuenta de proveedor no disparaba ningún refetch en la pantalla.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'combo_items'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.combo_items';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'provider_accounts'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.provider_accounts';
  END IF;
END $$;
