-- Migración de documentación — no cambia nada en producción si las tablas
-- ya existen (todo con IF NOT EXISTS), y la única función que sí se
-- re-declara (private.enc_key) usa CREATE OR REPLACE con el DDL exacto que
-- ya está corriendo hoy en producción (verificado 2026-08-22 vía
-- `SELECT pg_get_functiondef('private.enc_key()'::regprocedure)` en el SQL
-- Editor de Supabase).
--
-- Motivo: private.enc_key() —de la que depende el cifrado de TODAS las
-- credenciales de streaming guardadas— se creó a mano en producción y
-- nunca quedó en el historial de migraciones. Sin esto, el esquema no era
-- reconstruible ni auditable desde el repo.
--
-- No se versiona ningún secreto: la clave real vive como una FILA de datos
-- en private.app_secrets (key='credentials_key'), no en el código de la
-- función. Esta migración solo documenta el MECANISMO de lectura, nunca el
-- valor.

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS private.app_secrets (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE private.app_secrets IS 'Secretos de aplicación (p.ej. credentials_key, usada por private.enc_key()). Solo accesible vía funciones SECURITY DEFINER — nunca se expone directamente.';

ALTER TABLE private.app_secrets ENABLE ROW LEVEL SECURITY;
-- Sin policies: nadie accede directo por API/RLS. Solo lectura interna vía
-- funciones SECURITY DEFINER como private.enc_key(), que corren con los
-- privilegios del dueño de la función, no los del caller.

CREATE OR REPLACE FUNCTION private.enc_key()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'private'
AS $function$
DECLARE
  _v text;
BEGIN
  SELECT value INTO _v FROM private.app_secrets WHERE key = 'credentials_key';
  IF _v IS NULL OR _v = '' THEN
    RAISE EXCEPTION 'Encryption key is not configured';
  END IF;
  RETURN _v;
END;
$function$;
