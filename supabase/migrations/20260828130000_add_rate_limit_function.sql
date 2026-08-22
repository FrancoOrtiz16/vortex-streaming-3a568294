-- Rate limiting básico por ventana fija, sin infraestructura nueva (sin
-- Redis/KV): una fila por (key, ventana) con un contador que se incrementa
-- atómicamente vía UPSERT. Pensado para proteger endpoints sensibles como
-- binance-pay-create (que puede generar órdenes de hasta $100.000) sin
-- límite de frecuencia hoy.

CREATE TABLE IF NOT EXISTS public.rate_limit_counters (
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);

COMMENT ON TABLE public.rate_limit_counters IS 'Contadores de rate limiting por ventana fija, usados por check_and_increment_rate_limit().';

ALTER TABLE public.rate_limit_counters ENABLE ROW LEVEL SECURITY;

-- Solo se accede vía la función SECURITY DEFINER de abajo, invocada por las
-- Edge Functions con el service role. Ningún rol necesita tocar la tabla
-- directamente.
DROP POLICY IF EXISTS "No direct access to rate_limit_counters" ON public.rate_limit_counters;
CREATE POLICY "No direct access to rate_limit_counters"
  ON public.rate_limit_counters
  FOR ALL
  TO authenticated, anon
  USING (false)
  WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  _key text,
  _max_count integer,
  _window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _window_start timestamptz;
  _count integer;
BEGIN
  _window_start := to_timestamp(floor(extract(epoch FROM now()) / _window_seconds) * _window_seconds);

  INSERT INTO public.rate_limit_counters (key, window_start, count)
  VALUES (_key, _window_start, 1)
  ON CONFLICT (key, window_start)
  DO UPDATE SET count = public.rate_limit_counters.count + 1
  RETURNING count INTO _count;

  -- Limpieza oportunista de ventanas viejas (probabilística, sin pg_cron):
  -- evita que la tabla crezca sin límite sin necesitar un job programado.
  IF random() < 0.01 THEN
    DELETE FROM public.rate_limit_counters WHERE window_start < now() - interval '1 day';
  END IF;

  RETURN _count <= _max_count;
END;
$$;

REVOKE ALL ON FUNCTION public.check_and_increment_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_and_increment_rate_limit(text, integer, integer) TO service_role;
