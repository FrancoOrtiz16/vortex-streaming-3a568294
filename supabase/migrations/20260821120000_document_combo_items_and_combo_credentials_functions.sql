-- Migración de corrección de documentación — 2026-08-21
-- Mismo patrón que 20260712120000_documentar_estado_real_migraciones.sql y
-- 20260820120000_document_provider_accounts_combo_subscription_items.sql:
-- esta migración NO cambia nada en la base de datos real.
--
-- `combo_items` (qué servicios componen cada combo) y las funciones
-- get_combo_items_credentials()/set_combo_item_credentials() (leer/escribir
-- las credenciales cifradas de cada perfil dentro de un combo comprado) se
-- crearon en producción sin quedar registradas en ningún archivo de este
-- directorio. Se re-declaran aquí tal cual existen hoy (columnas,
-- constraints, RLS, políticas, cuerpo de las funciones y grants),
-- verificado el 2026-08-21 contra producción vía el SQL Editor de Supabase.
--
-- NOTA (no ejecutable, solo documentación): a diferencia de
-- provider_accounts (credential_email/credential_password en texto plano,
-- ver 20260820120000_...sql), estas dos funciones sí cifran/descifran
-- correctamente con pgp_sym_encrypt/_try_decrypt_legacy, y validan
-- auth.uid() + rol admin o dueño de la suscripción antes de tocar
-- combo_subscription_items. No hay hallazgo de seguridad nuevo aquí.

CREATE TABLE IF NOT EXISTS public.combo_items (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  combo_service_id uuid,
  included_service_id uuid,
  sort_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  CONSTRAINT combo_items_pkey PRIMARY KEY (id),
  CONSTRAINT combo_items_combo_service_id_fkey
    FOREIGN KEY (combo_service_id) REFERENCES public.services(id) ON DELETE CASCADE,
  CONSTRAINT combo_items_included_service_id_fkey
    FOREIGN KEY (included_service_id) REFERENCES public.services(id) ON DELETE CASCADE
);

ALTER TABLE public.combo_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "combo_items_admin_write" ON public.combo_items;
CREATE POLICY "combo_items_admin_write"
ON public.combo_items
FOR ALL
TO public
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = auth.uid() AND user_roles.role = 'admin'::app_role
  )
);

DROP POLICY IF EXISTS "combo_items_public_read" ON public.combo_items;
CREATE POLICY "combo_items_public_read"
ON public.combo_items
FOR SELECT
TO public
USING (true);

CREATE OR REPLACE FUNCTION public.get_combo_items_credentials(_subscription_id uuid)
RETURNS TABLE(
  id uuid,
  service_name text,
  credential_email text,
  credential_password text,
  profile_name text,
  profile_pin text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
  _owner_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT s.user_id INTO _owner_id FROM public.subscriptions s WHERE s.id = _subscription_id;
  IF _owner_id IS NULL THEN
    RAISE EXCEPTION 'Subscription not found';
  END IF;

  IF _owner_id != auth.uid() AND NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  SELECT
    ci.id,
    ci.service_name,
    public._try_decrypt_legacy(ci.credential_email, _enc_key),
    public._try_decrypt_legacy(ci.credential_password, _enc_key),
    ci.profile_name,
    ci.profile_pin
  FROM combo_subscription_items ci
  WHERE ci.subscription_id = _subscription_id
  ORDER BY ci.sort_order ASC;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_combo_items_credentials(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_combo_items_credentials(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_combo_item_credentials(_item_id uuid, _credential_email text, _credential_password text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  UPDATE public.combo_subscription_items
  SET
    credential_email = CASE WHEN _credential_email IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_email, _enc_key), 'base64') END,
    credential_password = CASE WHEN _credential_password IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64') END
  WHERE id = _item_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_combo_item_credentials(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_combo_item_credentials(uuid, text, text) TO authenticated, service_role;
