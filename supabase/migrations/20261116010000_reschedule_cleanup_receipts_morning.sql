-- Mueve la limpieza diaria de comprobantes (cleanup-receipts) de las
-- 03:00 VET (07:00 UTC) a las 08:15 VET (12:15 UTC), para que la base pueda
-- descansar de noche y toda la actividad programada arranque a las 8 AM.
-- Ya aplicado en la base el 2026-11-16.
DO $$
DECLARE
  v_jobid bigint;
BEGIN
  SELECT jobid INTO v_jobid FROM cron.job WHERE jobname = 'cleanup-receipts';
  IF v_jobid IS NOT NULL THEN
    PERFORM cron.alter_job(v_jobid, schedule := '15 12 * * *');
  END IF;
END $$;
