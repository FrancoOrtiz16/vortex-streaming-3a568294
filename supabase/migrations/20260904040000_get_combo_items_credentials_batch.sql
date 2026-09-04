-- El buscador de Suscripciones (admin) buscaba correos de combo comparando
-- contra combo_subscription_items.credential_email directo, sin desencriptar
-- (commit 376f91b, "arreglo" que en realidad no arreglaba nada). Esa columna
-- está cifrada con pgp_sym_encrypt, igual que subscriptions.credential_email
-- — confirmado por get_active_profile_buyer_breakdown_by_email(), que ya
-- necesita _try_decrypt_legacy() para leerla. Comparar el correo tipeado por
-- el admin contra el ciphertext en base64 nunca podía coincidir.
--
-- No existía ninguna RPC batch para combos (solo get_combo_items_credentials,
-- que trae los ítems de UNA sola suscripción). Esta agrega el batch,
-- análogo a get_subscriptions_credentials_batch(_subscription_ids), para
-- desencriptar de una sola vez los correos de combo de todas las
-- suscripciones cargadas en la pantalla admin.

CREATE OR REPLACE FUNCTION public.get_combo_items_credentials_batch(_subscription_ids uuid[])
RETURNS TABLE(subscription_id uuid, id uuid, credential_email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;

  RETURN QUERY
  SELECT ci.subscription_id, ci.id, public._try_decrypt_legacy(ci.credential_email, _enc_key)
  FROM public.combo_subscription_items ci
  WHERE ci.subscription_id = ANY(_subscription_ids);
END;
$function$;
