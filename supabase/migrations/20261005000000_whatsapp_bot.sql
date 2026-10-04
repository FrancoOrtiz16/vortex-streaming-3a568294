-- Bot de WhatsApp (no oficial) para recordatorios de renovación
--
-- El bot (carpeta whatsapp-bot/, corre en un servidor aparte con Baileys)
-- NO tiene acceso a la base: solo puede llamar a las funciones
-- whatsapp_bot_* de abajo, con un secreto propio. Así, si alguien se
-- llevara el servidor, lo único que puede hacer es leer la cola de avisos y
-- marcar su estado — no puede tocar suscripciones, pagos ni usuarios.
--
-- Flujo:
--   1. pg_cron, todos los días a las 08:00 de Venezuela, arma la cola
--      (enqueue_whatsapp_renewal_reminders): un mensaje POR TELÉFONO con
--      todos sus servicios que vencen en 3 días.
--   2. El bot pide de a un mensaje (whatsapp_bot_claim), que solo le da si
--      el bot está encendido, dentro del horario y bajo el tope diario.
--   3. El bot informa cómo salió (whatsapp_bot_report). Con 5 fallos
--      seguidos, el bot se pausa solo y se avisa por push a los admins.
--   4. Si un cliente responde BAJA, el bot lo registra
--      (whatsapp_bot_opt_out) y no se le vuelve a escribir.
--
-- Configuración (app_settings, se edita desde Admin → Ajustes):
--   whatsapp_bot_enabled     'true' / 'false' (arranca apagado)
--   whatsapp_bot_daily_cap   tope de mensajes por día (default 40)
--   whatsapp_bot_hours       horario de envío en Venezuela, ej. '9-19'
-- Estado (lo escribe el bot): whatsapp_bot_connection, whatsapp_bot_last_seen,
-- whatsapp_bot_status, whatsapp_bot_consecutive_failures.
--
-- Después de correr esto, generar el secreto del bot (una sola vez) con:
--   select public.whatsapp_bot_rotate_secret();
-- y pegarlo en el .env del servidor del bot (WHATSAPP_BOT_SECRET).
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ---------------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  kind text NOT NULL,
  scheduled_for date NOT NULL,
  body text NOT NULL,
  subscription_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  user_id uuid,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (phone, kind, scheduled_for)
);

CREATE INDEX IF NOT EXISTS whatsapp_outbox_pending_idx
  ON public.whatsapp_outbox (scheduled_for, created_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.whatsapp_opt_outs (
  phone text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Hash del secreto del bot. Sin políticas RLS: nadie la lee por la API.
CREATE TABLE IF NOT EXISTS public.whatsapp_bot_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  secret_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_opt_outs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_bot_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_bot_config FROM anon, authenticated;

DROP POLICY IF EXISTS "Admins manage whatsapp outbox" ON public.whatsapp_outbox;
CREATE POLICY "Admins manage whatsapp outbox" ON public.whatsapp_outbox
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins manage whatsapp opt outs" ON public.whatsapp_opt_outs;
CREATE POLICY "Admins manage whatsapp opt outs" ON public.whatsapp_opt_outs
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.app_settings (key, value)
VALUES ('whatsapp_bot_enabled', 'false'), ('whatsapp_bot_daily_cap', '40'), ('whatsapp_bot_hours', '9-19')
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------

-- Mismo criterio que normalizeWhatsAppPhone (resellerUtils.ts): solo
-- dígitos, y los números venezolanos 04xx/02xx/4xx pasan a 58xxx.
CREATE OR REPLACE FUNCTION public.normalize_whatsapp_phone(p_raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN d IS NULL OR d = '' THEN NULL
    WHEN d ~ '^0[24][0-9]{9}$' THEN '58' || substr(d, 2)
    WHEN d ~ '^4[0-9]{9}$' THEN '58' || d
    ELSE d
  END
  FROM (SELECT regexp_replace(COALESCE(p_raw, ''), '[^0-9]', '', 'g') AS d) x;
$function$;

CREATE OR REPLACE FUNCTION public._whatsapp_bot_setting(p_key text, p_default text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE((SELECT value FROM public.app_settings WHERE key = p_key), p_default);
$function$;

CREATE OR REPLACE FUNCTION public._whatsapp_bot_set_setting(p_key text, p_value text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  INSERT INTO public.app_settings (key, value, updated_at)
  VALUES (p_key, p_value, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
$function$;

CREATE OR REPLACE FUNCTION public._whatsapp_bot_check_secret(p_secret text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  IF p_secret IS NULL OR length(p_secret) < 32 OR NOT EXISTS (
    SELECT 1 FROM public.whatsapp_bot_config
    WHERE id = 1 AND secret_hash = encode(extensions.digest(p_secret, 'sha256'), 'hex')
  ) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
END;
$function$;

-- Pausa el bot y avisa por push a los admins (send-admin-push, tipo
-- 'whatsapp_bot': el texto lo arma la función leyendo whatsapp_bot_status,
-- no viaja en la petición).
CREATE OR REPLACE FUNCTION public._whatsapp_bot_pause(p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _secret text;
BEGIN
  PERFORM public._whatsapp_bot_set_setting('whatsapp_bot_enabled', 'false');
  PERFORM public._whatsapp_bot_set_setting('whatsapp_bot_status', left(p_reason, 300));

  SELECT value INTO _secret FROM public.app_settings WHERE key = 'push_trigger_secret';
  PERFORM net.http_post(
    url := 'https://qxmecegqnapcjlchjqld.supabase.co/functions/v1/send-admin-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-trigger-secret', COALESCE(_secret, '')),
    body := jsonb_build_object('type', 'whatsapp_bot')
  );
EXCEPTION WHEN OTHERS THEN
  -- El push es best-effort: la pausa ya quedó guardada.
  NULL;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Armado diario de la cola
-- ---------------------------------------------------------------------------
-- Suscripciones activas que vencen en 3 días (fecha de Venezuela). Un solo
-- mensaje por teléfono, con todos sus servicios. Teléfono: misma regla que
-- pickMessagingPhone (src/lib/messagingPhone.ts) — la cuenta especializada
-- usa client_phone; un cliente normal, su teléfono de cuenta y si no tiene,
-- client_phone. Las suscripciones de resellers y admins NO entran: el
-- reseller avisa a sus propios clientes desde su panel.
CREATE OR REPLACE FUNCTION public.enqueue_whatsapp_renewal_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _today date := (now() AT TIME ZONE 'America/Caracas')::date;
  _target date := _today + 3;
  _support text := public.normalize_whatsapp_phone(public._whatsapp_bot_setting('admin_whatsapp', ''));
  _contact text;
  _inserted integer;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  _contact := CASE WHEN _support IS NOT NULL
    THEN 'escríbenos a nuestro WhatsApp de atención: wa.me/' || _support
    ELSE 'ingresa a vortex-streaming.lovable.app' END;

  -- Lo que no se llegó a mandar el día que tocaba ya no se manda.
  UPDATE public.whatsapp_outbox
     SET status = 'skipped', last_error = 'No se envió el día programado', updated_at = now()
   WHERE status IN ('pending', 'sending') AND scheduled_for < _today;

  WITH due AS (
    SELECT s.id, s.user_id, s.service_name,
           p.display_name,
           public.normalize_whatsapp_phone(
             CASE WHEN lower(COALESCE(p.email, '')) = 'fg25012005@gmail.com'
               THEN COALESCE(NULLIF(btrim(s.client_phone), ''), NULLIF(btrim(COALESCE(p.phone, p.profile_phone)), ''))
               ELSE COALESCE(NULLIF(btrim(COALESCE(p.phone, p.profile_phone)), ''), NULLIF(btrim(s.client_phone), ''))
             END
           ) AS phone
    FROM public.subscriptions s
    LEFT JOIN public.profiles p ON p.user_id = s.user_id
    WHERE s.status IN ('active', 'confirmed')
      AND (s.next_renewal AT TIME ZONE 'America/Caracas')::date = _target
      AND (s.user_id IS NULL OR (
        NOT public.has_role(s.user_id, 'reseller') AND NOT public.has_role(s.user_id, 'admin')
      ))
  ),
  grouped AS (
    SELECT d.phone,
           (array_agg(d.user_id) FILTER (WHERE d.user_id IS NOT NULL))[1] AS user_id,
           array_agg(d.id) AS subscription_ids,
           string_agg(DISTINCT '*' || d.service_name || '*', ', ') AS services,
           count(*) AS n,
           NULLIF(split_part(btrim(COALESCE(max(d.display_name), '')), ' ', 1), '') AS first_name
    FROM due d
    WHERE d.phone ~ '^[1-9][0-9]{9,14}$'
      AND NOT EXISTS (SELECT 1 FROM public.whatsapp_opt_outs o WHERE o.phone = d.phone)
    GROUP BY d.phone
  )
  INSERT INTO public.whatsapp_outbox (phone, kind, scheduled_for, body, subscription_ids, user_id)
  SELECT g.phone, 'renewal_3d', _today,
         -- Tres versiones del texto que se alternan: mensajes idénticos en
         -- serie son una de las señales de spam que mira WhatsApp.
         CASE (abs(hashtext(g.phone || _today::text)) % 3)
           WHEN 0 THEN
             'Hola' || COALESCE(' ' || g.first_name, '') || ' 👋 Te escribimos de *Vortex Streaming*.' || E'\n\n'
             || CASE WHEN g.n > 1 THEN 'Tus servicios ' ELSE 'Tu servicio ' END || g.services
             || CASE WHEN g.n > 1 THEN ' vencen' ELSE ' vence' END || ' el *' || to_char(_target, 'DD/MM/YYYY') || '*.' || E'\n\n'
             || 'Para renovar ' || _contact || '.' || E'\n\n'
             || '_Si no deseas recibir estos avisos, responde BAJA._'
           WHEN 1 THEN
             '¡Hola' || COALESCE(' ' || g.first_name, '') || '! Desde *Vortex Streaming* te recordamos que '
             || CASE WHEN g.n > 1 THEN 'tus servicios ' ELSE 'tu servicio ' END || g.services
             || CASE WHEN g.n > 1 THEN ' vencen' ELSE ' vence' END || ' en 3 días (*' || to_char(_target, 'DD/MM/YYYY') || '*).' || E'\n\n'
             || 'Si quieres renovar, ' || _contact || '.' || E'\n\n'
             || '_Responde BAJA si no quieres recibir más recordatorios._'
           ELSE
             'Hola' || COALESCE(' ' || g.first_name, '') || ', ¿cómo estás? 😊' || E'\n\n'
             || 'Te avisamos de *Vortex Streaming*: ' || CASE WHEN g.n > 1 THEN 'tus servicios ' ELSE 'tu servicio ' END || g.services
             || CASE WHEN g.n > 1 THEN ' vencen' ELSE ' vence' END || ' el *' || to_char(_target, 'DD/MM/YYYY') || '*.' || E'\n\n'
             || 'Para seguir disfrutándolo, ' || _contact || '.' || E'\n\n'
             || '_Para dejar de recibir estos avisos, responde BAJA._'
         END,
         g.subscription_ids, g.user_id
  FROM grouped g
  ON CONFLICT (phone, kind, scheduled_for) DO NOTHING;

  GET DIAGNOSTICS _inserted = ROW_COUNT;
  RETURN _inserted;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Funciones que usa el bot (con su secreto, sin acceso a nada más)
-- ---------------------------------------------------------------------------

-- Entrega UN mensaje para enviar, o nada si el bot está apagado, fuera de
-- horario o ya llegó al tope del día.
CREATE OR REPLACE FUNCTION public.whatsapp_bot_claim(p_secret text)
RETURNS TABLE(id uuid, phone text, body text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  _now_vet timestamp := now() AT TIME ZONE 'America/Caracas';
  _today date := _now_vet::date;
  _hours text := public._whatsapp_bot_setting('whatsapp_bot_hours', '9-19');
  _start int;
  _end int;
  _cap int;
  _sent_today int;
  _row public.whatsapp_outbox%ROWTYPE;
BEGIN
  PERFORM public._whatsapp_bot_check_secret(p_secret);

  IF public._whatsapp_bot_setting('whatsapp_bot_enabled', 'false') <> 'true' THEN
    RETURN;
  END IF;

  _start := COALESCE(NULLIF(split_part(_hours, '-', 1), '')::int, 9);
  _end := COALESCE(NULLIF(split_part(_hours, '-', 2), '')::int, 19);
  IF extract(hour FROM _now_vet) < _start OR extract(hour FROM _now_vet) >= _end THEN
    RETURN;
  END IF;

  _cap := COALESCE(NULLIF(public._whatsapp_bot_setting('whatsapp_bot_daily_cap', '40'), '')::int, 40);
  SELECT count(*) INTO _sent_today
  FROM public.whatsapp_outbox o
  WHERE o.status = 'sent' AND (o.sent_at AT TIME ZONE 'America/Caracas')::date = _today;
  IF _sent_today >= _cap THEN
    RETURN;
  END IF;

  -- Un envío que quedó colgado (el bot se cayó a mitad) vuelve a la cola.
  UPDATE public.whatsapp_outbox o
     SET status = 'pending', updated_at = now()
   WHERE o.status = 'sending' AND o.claimed_at < now() - interval '10 minutes';

  SELECT * INTO _row
  FROM public.whatsapp_outbox o
  WHERE o.status = 'pending' AND o.scheduled_for = _today
    AND NOT EXISTS (SELECT 1 FROM public.whatsapp_opt_outs x WHERE x.phone = o.phone)
  ORDER BY o.created_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.whatsapp_outbox o
     SET status = 'sending', attempts = o.attempts + 1, claimed_at = now(), updated_at = now()
   WHERE o.id = _row.id;

  RETURN QUERY SELECT _row.id, _row.phone, _row.body;
END;
$function$;

-- Resultado de un envío. p_permanent = el error no se arregla reintentando
-- (ej. el número no tiene WhatsApp): no se reintenta ni cuenta para la
-- pausa automática.
CREATE OR REPLACE FUNCTION public.whatsapp_bot_report(p_secret text, p_id uuid, p_ok boolean, p_error text DEFAULT NULL, p_permanent boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _attempts int;
  _failures int;
BEGIN
  PERFORM public._whatsapp_bot_check_secret(p_secret);

  IF p_ok THEN
    UPDATE public.whatsapp_outbox
       SET status = 'sent', sent_at = now(), last_error = NULL, updated_at = now()
     WHERE id = p_id;
    PERFORM public._whatsapp_bot_set_setting('whatsapp_bot_consecutive_failures', '0');
    RETURN;
  END IF;

  SELECT attempts INTO _attempts FROM public.whatsapp_outbox WHERE id = p_id;
  UPDATE public.whatsapp_outbox
     SET status = CASE WHEN p_permanent OR COALESCE(_attempts, 0) >= 3 THEN 'failed' ELSE 'pending' END,
         last_error = left(COALESCE(p_error, 'Error desconocido'), 300),
         updated_at = now()
   WHERE id = p_id;

  IF p_permanent THEN
    RETURN;
  END IF;

  _failures := COALESCE(NULLIF(public._whatsapp_bot_setting('whatsapp_bot_consecutive_failures', '0'), '')::int, 0) + 1;
  PERFORM public._whatsapp_bot_set_setting('whatsapp_bot_consecutive_failures', _failures::text);
  IF _failures >= 5 THEN
    PERFORM public._whatsapp_bot_pause(
      'Pausado automáticamente: 5 envíos fallidos seguidos. Último error: ' || left(COALESCE(p_error, ''), 150)
    );
  END IF;
END;
$function$;

-- El cliente respondió BAJA.
CREATE OR REPLACE FUNCTION public.whatsapp_bot_opt_out(p_secret text, p_phone text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _phone text := public.normalize_whatsapp_phone(p_phone);
BEGIN
  PERFORM public._whatsapp_bot_check_secret(p_secret);
  IF _phone IS NULL THEN RETURN; END IF;

  INSERT INTO public.whatsapp_opt_outs (phone) VALUES (_phone) ON CONFLICT (phone) DO NOTHING;
  UPDATE public.whatsapp_outbox
     SET status = 'skipped', last_error = 'El cliente pidió la baja', updated_at = now()
   WHERE phone = _phone AND status = 'pending';
END;
$function$;

-- Latido del bot: estado de la conexión, para verlo en el panel. Si
-- WhatsApp cerró la sesión, se pausa y se avisa.
CREATE OR REPLACE FUNCTION public.whatsapp_bot_heartbeat(p_secret text, p_connection text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._whatsapp_bot_check_secret(p_secret);
  PERFORM public._whatsapp_bot_set_setting('whatsapp_bot_connection', left(COALESCE(p_connection, ''), 100));
  PERFORM public._whatsapp_bot_set_setting('whatsapp_bot_last_seen', now()::text);

  IF p_connection = 'logged_out' AND public._whatsapp_bot_setting('whatsapp_bot_enabled', 'false') = 'true' THEN
    PERFORM public._whatsapp_bot_pause(
      'Pausado automáticamente: WhatsApp cerró la sesión del bot (posible bloqueo o sesión cerrada desde el teléfono).'
    );
  END IF;

  RETURN jsonb_build_object(
    'enabled', public._whatsapp_bot_setting('whatsapp_bot_enabled', 'false') = 'true',
    'support_phone', public.normalize_whatsapp_phone(public._whatsapp_bot_setting('admin_whatsapp', ''))
  );
END;
$function$;

-- Genera un secreto nuevo para el bot y lo devuelve UNA vez (se guarda solo
-- su hash). Solo se puede correr desde el SQL Editor.
CREATE OR REPLACE FUNCTION public.whatsapp_bot_rotate_secret()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _secret text := encode(extensions.gen_random_bytes(32), 'hex');
BEGIN
  INSERT INTO public.whatsapp_bot_config (id, secret_hash, updated_at)
  VALUES (1, encode(extensions.digest(_secret, 'sha256'), 'hex'), now())
  ON CONFLICT (id) DO UPDATE SET secret_hash = EXCLUDED.secret_hash, updated_at = now();
  RETURN _secret;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Permisos
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public._whatsapp_bot_setting(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._whatsapp_bot_set_setting(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._whatsapp_bot_check_secret(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._whatsapp_bot_pause(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.whatsapp_bot_rotate_secret() FROM PUBLIC, anon, authenticated;

-- El panel admin puede encolar a mano (la función verifica el rol).
REVOKE ALL ON FUNCTION public.enqueue_whatsapp_renewal_reminders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enqueue_whatsapp_renewal_reminders() TO authenticated;

-- El bot entra con la clave pública (anon) + su secreto.
GRANT EXECUTE ON FUNCTION public.whatsapp_bot_claim(text) TO anon;
GRANT EXECUTE ON FUNCTION public.whatsapp_bot_report(text, uuid, boolean, text, boolean) TO anon;
GRANT EXECUTE ON FUNCTION public.whatsapp_bot_opt_out(text, text) TO anon;
GRANT EXECUTE ON FUNCTION public.whatsapp_bot_heartbeat(text, text) TO anon;

-- ---------------------------------------------------------------------------
-- 6. pg_cron: arma la cola todos los días a las 08:00 de Venezuela (12:00 UTC)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'enqueue-whatsapp-renewal-reminders';
  PERFORM cron.schedule('enqueue-whatsapp-renewal-reminders', '0 12 * * *', 'select public.enqueue_whatsapp_renewal_reminders();');
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'No se pudo programar pg_cron (%): volvé a correr solo esta sección.', SQLERRM;
END $$;

NOTIFY pgrst, 'reload schema';
