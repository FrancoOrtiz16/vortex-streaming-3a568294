-- profit_api_subscription_emails: correo de cuenta descifrado de cada
-- suscripción, para que la Edge Function profit-api (billetera del dueño)
-- clasifique el costo de ventas en cuentas compartidas igual que el panel.
--
-- get_subscriptions_credentials_batch() no sirve para esto: exige un admin
-- logueado (auth.uid()), y profit-api llama con la service_role. Esta
-- variante devuelve SOLO el correo (nunca contraseña ni PIN) y solo la
-- puede ejecutar la service_role — ni anon ni authenticated.
--
-- No se aplica sola: correr a mano en el SQL Editor de Supabase.

CREATE OR REPLACE FUNCTION public.profit_api_subscription_emails(_subscription_ids uuid[])
RETURNS TABLE(id uuid, credential_email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
BEGIN
  RETURN QUERY
  SELECT s.id, lower(trim(public._try_decrypt_legacy(s.credential_email, _enc_key)))
  FROM public.subscriptions s
  WHERE s.id = ANY(_subscription_ids)
    AND s.credential_email IS NOT NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.profit_api_subscription_emails(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profit_api_subscription_emails(uuid[]) TO service_role;
