-- Quita la tarea programada "sync-service-promotions" (pg_cron cada minuto).
--
-- Corría 1.440 veces al día y mantenía la base despierta las 24 horas, lo que
-- consumía casi la mitad de los créditos de Cloud del período. Desde ahora las
-- promociones de precio se activan/vencen solo bajo demanda desde la web:
--   * al cargar el catálogo (servicesStore.ts, espera la sync antes de leer),
--   * antes de repreciar el carrito / pagar (cartStore.ts, force),
--   * al abrir/guardar en Admin → Promociones (PricePromotionsSection.tsx).
-- La función public.sync_service_promotions() NO se toca: sigue siendo
-- idempotente y ejecutable por anon/authenticated.
DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'sync-service-promotions';
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'No se pudo quitar el cron sync-service-promotions: %', SQLERRM;
END $$;
