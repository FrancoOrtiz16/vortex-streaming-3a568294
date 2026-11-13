-- Tasa automática: USDT (Binance P2P) + recargo fijo en Bs.
--
-- La Edge Function `update-usdt-rate` lee el precio del USDT, le suma
-- app_settings.usd_ves_rate_offset (10 Bs por defecto) y lo guarda en
-- app_settings.usd_ves_rate, la misma clave que ya usan la tienda
-- (CurrencyContext, en vivo) y los triggers que validan los pagos en Bs.
-- Nada de eso cambia: solo deja de hacer falta escribir la tasa a mano.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

-- 1. Valores iniciales (no pisa lo que ya exista).
INSERT INTO public.app_settings (key, value, updated_at)
VALUES
  ('usd_ves_rate_auto', 'true', now()),
  ('usd_ves_rate_offset', '10', now())
ON CONFLICT (key) DO NOTHING;

-- 2. pg_cron: cada 15 minutos llama a la Edge Function con el mismo secreto
--    que usan los triggers de send-admin-push (app_settings.push_trigger_secret).
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_net;
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'update-usdt-rate';
  PERFORM cron.schedule(
    'update-usdt-rate',
    '*/15 * * * *',
    $cmd$
      SELECT net.http_post(
        url := 'https://qxmecegqnapcjlchjqld.supabase.co/functions/v1/update-usdt-rate',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-push-trigger-secret',
          COALESCE((SELECT value FROM public.app_settings WHERE key = 'push_trigger_secret'), '')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      );
    $cmd$
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'No se pudo programar pg_cron (%): activa las extensiones pg_cron y pg_net en Supabase → Database → Extensions y vuelve a correr solo esta sección.', SQLERRM;
END $$;
