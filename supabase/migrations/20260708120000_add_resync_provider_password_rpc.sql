CREATE OR REPLACE FUNCTION public.resync_provider_password(p_account_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := 'c1769208194a52bdcfdcf560ee1ac5c58610b9378b3c68dd8095f1817f18c76a';
  _email text;
  _password text;
  _affected integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT credential_email, credential_password
  INTO _email, _password
  FROM provider_accounts
  WHERE id = p_account_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cuenta de proveedor no encontrada';
  END IF;

  IF _password IS NULL OR _password = '' THEN
    RAISE EXCEPTION 'La cuenta no tiene contraseña guardada';
  END IF;

  UPDATE subscriptions
  SET credential_password = encode(pgp_sym_encrypt(_password, _enc_key), 'base64'),
      updated_at = NOW()
  WHERE public._try_decrypt_legacy(credential_email, _enc_key) = _email;

  GET DIAGNOSTICS _affected = ROW_COUNT;
  RETURN _affected;
END;
$function$;
