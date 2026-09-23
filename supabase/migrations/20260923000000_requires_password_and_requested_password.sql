-- Agrega la opción "Solicitar contraseña al cliente" (además del ya
-- existente "Solicitar correo al cliente") para productos de streaming que
-- necesitan que el cliente escriba su propia contraseña durante el
-- checkout (ej. para agregarlo como perfil con credenciales propias).
--
-- A diferencia de requested_email (que se guarda en texto plano, mismo
-- criterio que ya tenía el proyecto), la contraseña que escribe el cliente
-- se cifra con el mismo esquema que ya usa provider_accounts/subscriptions
-- para credential_email/credential_password (private.enc_key() +
-- pgp_sym_encrypt), para no sumar una segunda contraseña de cliente en
-- texto plano en la base.
--
-- No se requirió tocar validate_order_total/enforce_subscription_price_on_insert
-- ni ninguna política RLS de precio: estas columnas no participan del
-- cálculo del total del pedido.

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS requires_password boolean NOT NULL DEFAULT false;

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS requested_password text;

-- Cifra automáticamente lo que el checkout inserta en texto plano en
-- requested_password, para que subscriptionManager.ts pueda seguir
-- haciendo un INSERT normal (igual que ya hace con requested_email) sin
-- tener que llamar a una RPC de cifrado aparte. Solo corre en INSERT: igual
-- que requested_email, este dato no se vuelve a editar desde ninguna UI
-- después de creado (si en algún momento se agrega esa opción, hay que
-- revisar si conviene disparar este mismo trigger también en UPDATE OF
-- requested_password, con cuidado de no re-cifrar un valor ya cifrado).
CREATE OR REPLACE FUNCTION public.encrypt_requested_password()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  IF NEW.requested_password IS NOT NULL AND NEW.requested_password <> '' THEN
    NEW.requested_password := encode(pgp_sym_encrypt(NEW.requested_password, private.enc_key()), 'base64');
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS encrypt_requested_password_trigger ON public.subscriptions;
CREATE TRIGGER encrypt_requested_password_trigger
  BEFORE INSERT ON public.subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.encrypt_requested_password();

-- Único punto para que el admin vea la contraseña que pidió el cliente,
-- igual de acotado que get_subscription_credentials (admin-only,
-- descifra server-side, nunca expone private.enc_key() al cliente).
CREATE OR REPLACE FUNCTION public.get_subscription_requested_password(_subscription_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _encrypted text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;

  SELECT requested_password INTO _encrypted FROM public.subscriptions WHERE id = _subscription_id;
  IF _encrypted IS NULL OR _encrypted = '' THEN RETURN NULL; END IF;

  RETURN public._try_decrypt_legacy(_encrypted, private.enc_key());
END;
$function$;
