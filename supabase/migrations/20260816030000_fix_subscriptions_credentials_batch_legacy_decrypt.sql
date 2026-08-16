-- get_subscriptions_credentials_batch() usa pgp_sym_decrypt() en crudo, sin
-- el fallback de public._try_decrypt_legacy(). El cifrado de
-- credential_email/credential_password se introdujo en 20260502165608 y
-- nunca se migraron retroactivamente las suscripciones creadas antes de esa
-- fecha, así que esas filas "legacy" siguen en texto plano en la base.
--
-- pgp_sym_decrypt() lanza una excepción si el valor no es un paquete PGP
-- válido, y esa excepción aborta TODA la consulta por lote, no solo la fila
-- afectada. Como el buscador admin (AdminSubscriptionsNew /
-- useSubscriptionsAdminData) llama a esta función con los IDs de TODAS las
-- suscripciones visibles para poblar el mapa de correos descifrados usado
-- en la búsqueda, basta con que exista una sola fila legacy en toda la
-- tabla para que la función falle y el mapa quede vacío: la búsqueda por
-- correo de credenciales deja de funcionar para absolutamente todas las
-- filas, no solo la legacy.
--
-- Se reemplaza pgp_sym_decrypt() por _try_decrypt_legacy(), la misma
-- envoltura segura que ya usan get_subscription_credentials() y
-- get_provider_stock(): si el descifrado falla, devuelve el valor original
-- (texto plano) en vez de lanzar una excepción, así una fila legacy no
-- tumba el resto del lote.
CREATE OR REPLACE FUNCTION public.get_subscriptions_credentials_batch(_subscription_ids uuid[])
RETURNS TABLE(id uuid, credential_email text, credential_password text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  RETURN QUERY
  SELECT s.id,
    CASE WHEN s.credential_email IS NOT NULL THEN public._try_decrypt_legacy(s.credential_email, _enc_key) ELSE NULL END,
    CASE WHEN s.credential_password IS NOT NULL THEN public._try_decrypt_legacy(s.credential_password, _enc_key) ELSE NULL END
  FROM subscriptions s
  WHERE s.id = ANY(_subscription_ids) AND (s.user_id = auth.uid() OR has_role(auth.uid(),'admin'));
END;
$$;
