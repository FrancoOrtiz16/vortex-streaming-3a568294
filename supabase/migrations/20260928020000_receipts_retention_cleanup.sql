-- Retención de comprobantes de pago (bucket `receipts`)
--
-- Los comprobantes se acumulaban para siempre en Storage. Regla nueva: un
-- archivo se borra solo cuando se cumplen TODAS estas condiciones:
--   1. Se subió hace más de 30 días.
--   2. No es el comprobante vigente (el más reciente) de una suscripción que
--      todavía no venció (next_renewal > now()). Así, el comprobante de una
--      suscripción se guarda como mínimo mientras dure — también en planes
--      de más de 30 días — y en cuanto el cliente renueva y sube uno nuevo,
--      el viejo pasa a ser borrable.
--   3. No está en un pago de payment_history pendiente de aprobar, ni en un
--      pedido gaming pendiente/en proceso: nunca se borra algo que el admin
--      todavía no revisó.
-- Los archivos huérfanos (el cliente subió un comprobante y cambió de
-- archivo, o nunca terminó de pagar) también se borran a los 30 días.
--
-- "Comprobante vigente" = el más reciente de payment_history para esa
-- suscripción, o subscriptions.receipt_url si no hay ninguno — la misma
-- regla que usa el panel para mostrarlo (src/hooks/useReceiptModal.ts).
--
-- Borrar archivos: Supabase no permite un DELETE directo sobre
-- storage.objects, así que el borrado lo hace la Edge Function
-- `cleanup-receipts` (vía API de Storage). Esta migración solo define
-- QUÉ se borra y programa el pg_cron diario que llama a la función.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

-- ---------------------------------------------------------------------------
-- 1. Path dentro del bucket a partir de lo que quedó guardado en receipt_url
--    (URL pública, URL firmada o path pelado).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receipt_storage_path(p_url text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT NULLIF(
    regexp_replace(
      regexp_replace(split_part(btrim(p_url), '?', 1), '^.*/object/(public|sign|authenticated)/receipts/', ''),
      '^/*(receipts/+)?', ''
    ),
    ''
  );
$function$;

-- ---------------------------------------------------------------------------
-- 2. Archivos que se pueden borrar (los más viejos primero).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receipts_cleanup_candidates(
  p_retention_days integer DEFAULT 30,
  p_limit integer DEFAULT 500
)
RETURNS TABLE(name text, created_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'storage'
AS $function$
  WITH refs AS (
    -- Pagos todavía sin revisar.
    SELECT ph.receipt_url AS url, ph.user_id
    FROM public.payment_history ph
    WHERE ph.status = 'pending_approval' AND ph.receipt_url IS NOT NULL
    UNION ALL
    -- Pedidos gaming sin cerrar.
    SELECT g.receipt_url, g.user_id
    FROM public.gaming_topup_orders g
    WHERE g.status IN ('pending_approval', 'processing') AND g.receipt_url IS NOT NULL
    UNION ALL
    -- Comprobante vigente de cada suscripción no vencida.
    SELECT COALESCE(
             (SELECT ph.receipt_url
                FROM public.payment_history ph
               WHERE ph.subscription_id = s.id AND ph.receipt_url IS NOT NULL
               ORDER BY ph.created_at DESC
               LIMIT 1),
             s.receipt_url
           ),
           s.user_id
    FROM public.subscriptions s
    WHERE s.next_renewal > now()
  ),
  protected AS (
    SELECT public.receipt_storage_path(r.url) AS name
    FROM refs r
    WHERE r.url IS NOT NULL
    UNION
    -- Comprobantes viejos guardados solo con el nombre del archivo, sin la
    -- carpeta del usuario (mismo caso que cubre receiptPreviewUtils.ts).
    SELECT r.user_id::text || '/' || public.receipt_storage_path(r.url)
    FROM refs r
    WHERE r.url IS NOT NULL AND r.user_id IS NOT NULL
  )
  SELECT o.name, o.created_at
  FROM storage.objects o
  WHERE o.bucket_id = 'receipts'
    AND o.created_at < now() - make_interval(days => GREATEST(COALESCE(p_retention_days, 30), 30))
    AND NOT EXISTS (SELECT 1 FROM protected p WHERE p.name = o.name)
  ORDER BY o.created_at
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 1000);
$function$;

-- ---------------------------------------------------------------------------
-- 3. Tras borrar los archivos, deja en NULL los receipt_url que apuntaban a
--    ellos (así el panel muestra "sin comprobante" y no una imagen rota).
--    Los triggers de estas tablas dejan pasar el UPDATE porque corre sin
--    auth.uid() (service_role), y ninguno valida receipt_url.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receipts_cleanup_clear_references(p_names text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _total integer := 0;
  _count integer;
BEGIN
  IF p_names IS NULL OR cardinality(p_names) = 0 THEN
    RETURN 0;
  END IF;

  UPDATE public.payment_history t
     SET receipt_url = NULL
   WHERE t.receipt_url IS NOT NULL
     AND (public.receipt_storage_path(t.receipt_url) = ANY (p_names)
          OR t.user_id::text || '/' || public.receipt_storage_path(t.receipt_url) = ANY (p_names));
  GET DIAGNOSTICS _count = ROW_COUNT;
  _total := _total + _count;

  UPDATE public.subscriptions t
     SET receipt_url = NULL
   WHERE t.receipt_url IS NOT NULL
     AND (public.receipt_storage_path(t.receipt_url) = ANY (p_names)
          OR t.user_id::text || '/' || public.receipt_storage_path(t.receipt_url) = ANY (p_names));
  GET DIAGNOSTICS _count = ROW_COUNT;
  _total := _total + _count;

  UPDATE public.gaming_topup_orders t
     SET receipt_url = NULL
   WHERE t.receipt_url IS NOT NULL
     AND (public.receipt_storage_path(t.receipt_url) = ANY (p_names)
          OR t.user_id::text || '/' || public.receipt_storage_path(t.receipt_url) = ANY (p_names));
  GET DIAGNOSTICS _count = ROW_COUNT;
  _total := _total + _count;

  RETURN _total;
END;
$function$;

-- Solo la Edge Function (service_role) puede listar/limpiar.
REVOKE ALL ON FUNCTION public.receipts_cleanup_candidates(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.receipts_cleanup_clear_references(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receipts_cleanup_candidates(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.receipts_cleanup_clear_references(text[]) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. pg_cron: todos los días a las 07:00 UTC (03:00 en Venezuela) llama a la
--    Edge Function con el mismo secreto que usan los triggers de
--    send-admin-push (app_settings.push_trigger_secret).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_net;
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'cleanup-receipts';
  PERFORM cron.schedule(
    'cleanup-receipts',
    '0 7 * * *',
    $cmd$
      SELECT net.http_post(
        url := 'https://qxmecegqnapcjlchjqld.supabase.co/functions/v1/cleanup-receipts',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-push-trigger-secret',
          COALESCE((SELECT value FROM public.app_settings WHERE key = 'push_trigger_secret'), '')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      );
    $cmd$
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'No se pudo programar pg_cron (%): activá las extensiones pg_cron y pg_net en Supabase → Database → Extensions y volvé a correr solo esta sección.', SQLERRM;
END $$;
