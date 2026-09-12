CREATE OR REPLACE FUNCTION public.resync_provider_password(p_account_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
  _password text;
  _email text;
  _affected integer;
  _combo_affected integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;

  SELECT credential_password, credential_email INTO _password, _email
  FROM provider_accounts WHERE id = p_account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cuenta de proveedor no encontrada'; END IF;

  _password := public._try_decrypt_legacy(_password, _enc_key);
  _email := public._try_decrypt_legacy(_email, _enc_key);
  IF _password IS NULL OR _password = '' THEN RAISE EXCEPTION 'La cuenta no tiene contraseña guardada'; END IF;

  -- Se reparte correo + contraseña juntos: si el admin cambió el correo de
  -- la cuenta de proveedor, las suscripciones ligadas a esa cuenta quedaban
  -- con el correo viejo y credenciales que ya no sirven.
  UPDATE subscriptions
  SET credential_password = encode(pgp_sym_encrypt(_password, _enc_key), 'base64'),
      credential_email = CASE
        WHEN _email IS NULL OR _email = '' THEN credential_email
        ELSE encode(pgp_sym_encrypt(_email, _enc_key), 'base64')
      END,
      updated_at = NOW()
  WHERE provider_account_id = p_account_id AND status NOT IN ('cancelled', 'expired', 'rejected');
  GET DIAGNOSTICS _affected = ROW_COUNT;

  UPDATE combo_subscription_items ci
  SET credential_password = encode(pgp_sym_encrypt(_password, _enc_key), 'base64'),
      credential_email = CASE
        WHEN _email IS NULL OR _email = '' THEN ci.credential_email
        ELSE encode(pgp_sym_encrypt(_email, _enc_key), 'base64')
      END
  FROM subscriptions s
  WHERE ci.subscription_id = s.id
    AND ci.provider_account_id = p_account_id
    AND ci.status NOT IN ('cancelled', 'expired', 'rejected');
  GET DIAGNOSTICS _combo_affected = ROW_COUNT;

  RETURN _affected + _combo_affected;
END;
$function$;

CREATE OR REPLACE FUNCTION public.upsert_provider_account(_id uuid, _service_name text, _credential_email text, _credential_password text, _provider_id text, _expiry_date date, _notes text, _total_profiles integer, _force_available boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
  _result_id uuid;
  _old_email text;
  _new_email text := nullif(btrim(coalesce(_credential_email, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF _id IS NULL THEN
    INSERT INTO public.provider_accounts (
      service_name, credential_email, credential_password, provider_id, expiry_date, notes, total_profiles, force_available
    ) VALUES (
      _service_name,
      CASE WHEN _credential_email IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_email, _enc_key), 'base64') END,
      CASE WHEN _credential_password IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64') END,
      _provider_id, _expiry_date, _notes, coalesce(_total_profiles, 1), coalesce(_force_available, false)
    )
    RETURNING id INTO _result_id;
  ELSE
    SELECT lower(btrim(public._try_decrypt_legacy(credential_email, _enc_key)))
    INTO _old_email
    FROM public.provider_accounts WHERE id = _id;

    UPDATE public.provider_accounts SET
      service_name = _service_name,
      credential_email = CASE WHEN _credential_email IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_email, _enc_key), 'base64') END,
      credential_password = CASE WHEN _credential_password IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64') END,
      provider_id = _provider_id,
      expiry_date = _expiry_date,
      notes = _notes,
      total_profiles = coalesce(_total_profiles, 1),
      force_available = coalesce(_force_available, false),
      updated_at = now()
    WHERE id = _id
    RETURNING id INTO _result_id;

    -- Si cambió el correo de la cuenta, arrastrar el correo (y la clave
    -- nueva, si vino) a las suscripciones que todavía tenían el correo
    -- anterior, aunque nunca hayan quedado ligadas por provider_account_id.
    IF _new_email IS NOT NULL AND _old_email IS NOT NULL AND _old_email <> lower(_new_email) THEN
      UPDATE public.subscriptions s
      SET credential_email = encode(pgp_sym_encrypt(_new_email, _enc_key), 'base64'),
          credential_password = CASE
            WHEN _credential_password IS NULL THEN s.credential_password
            ELSE encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64')
          END,
          provider_account_id = coalesce(s.provider_account_id, _result_id),
          updated_at = now()
      WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
        AND s.credential_email IS NOT NULL
        AND (
          s.provider_account_id = _result_id
          OR lower(btrim(public._try_decrypt_legacy(s.credential_email, _enc_key))) = _old_email
        );

      UPDATE public.combo_subscription_items ci
      SET credential_email = encode(pgp_sym_encrypt(_new_email, _enc_key), 'base64'),
          credential_password = CASE
            WHEN _credential_password IS NULL THEN ci.credential_password
            ELSE encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64')
          END,
          provider_account_id = coalesce(ci.provider_account_id, _result_id)
      WHERE ci.status NOT IN ('cancelled', 'expired', 'rejected')
        AND ci.credential_email IS NOT NULL
        AND (
          ci.provider_account_id = _result_id
          OR lower(btrim(public._try_decrypt_legacy(ci.credential_email, _enc_key))) = _old_email
        );
    END IF;
  END IF;

  RETURN _result_id;
END;
$function$;