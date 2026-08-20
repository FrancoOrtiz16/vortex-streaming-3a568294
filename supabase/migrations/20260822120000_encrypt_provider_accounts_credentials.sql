-- A diferencia de las migraciones "documentales" anteriores, esta SÍ cambia
-- datos reales: cifra provider_accounts.credential_email/credential_password
-- (hoy en texto plano — ver nota en 20260820120000_...sql) con el mismo
-- esquema que ya usan subscriptions/combo_subscription_items
-- (encode(pgp_sym_encrypt(valor, private.enc_key()), 'base64')), y actualiza
-- cada función que leía esas columnas asumiendo texto plano.
--
-- El UPDATE es idempotente: _try_decrypt_legacy(valor, key) devuelve el
-- mismo valor sin cambios cuando la desencriptación falla (ver su
-- definición — captura la excepción y hace `RETURN val`), lo que ocurre
-- siempre con texto plano real (un email con '@'/'.' ya rompe el
-- decode(...,'base64') interno). Por eso "sigue siendo igual al
-- desencriptarlo" es la señal de "todavía no está cifrado". Correr esta
-- migración dos veces no vuelve a cifrar filas ya cifradas.
DO $$
DECLARE
  _enc_key text := private.enc_key();
BEGIN
  UPDATE public.provider_accounts
  SET
    credential_email = CASE
      WHEN credential_email IS NOT NULL
        AND public._try_decrypt_legacy(credential_email, _enc_key) = credential_email
      THEN encode(pgp_sym_encrypt(credential_email, _enc_key), 'base64')
      ELSE credential_email
    END,
    credential_password = CASE
      WHEN credential_password IS NOT NULL
        AND public._try_decrypt_legacy(credential_password, _enc_key) = credential_password
      THEN encode(pgp_sym_encrypt(credential_password, _enc_key), 'base64')
      ELSE credential_password
    END;
END;
$$;

-- get_provider_stock() comparaba pa.credential_email (ahora cifrado) tal
-- cual contra el email ya desencriptado de subscriptions/combo_subscription_items.
-- Se desencripta pa.credential_email antes de comparar y de devolverlo.
CREATE OR REPLACE FUNCTION public.get_provider_stock()
RETURNS TABLE(
  id uuid,
  service_name text,
  credential_email text,
  total_profiles integer,
  is_active boolean,
  expiry_date date,
  profiles_used bigint,
  profiles_available bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
  WITH decrypted_accounts AS (
    SELECT
      pa.id,
      pa.service_name,
      public._try_decrypt_legacy(pa.credential_email, private.enc_key()) AS credential_email,
      pa.total_profiles,
      pa.is_active,
      pa.expiry_date
    FROM public.provider_accounts pa
  )
  SELECT da.id,
         da.service_name,
         da.credential_email,
         da.total_profiles,
         da.is_active,
         da.expiry_date,
         (count(DISTINCT s.id) FILTER (WHERE s.status = 'active')
           + count(DISTINCT ci.id) FILTER (WHERE cs.status = 'active')) AS profiles_used,
         da.total_profiles - (count(DISTINCT s.id) FILTER (WHERE s.status = 'active')
           + count(DISTINCT ci.id) FILTER (WHERE cs.status = 'active')) AS profiles_available
  FROM decrypted_accounts da
  LEFT JOIN public.subscriptions s
    ON s.credential_email IS NOT NULL
   AND lower(btrim(public._try_decrypt_legacy(s.credential_email, private.enc_key()))) = lower(btrim(da.credential_email))
  LEFT JOIN public.combo_subscription_items ci
    ON ci.credential_email IS NOT NULL
   AND lower(btrim(public._try_decrypt_legacy(ci.credential_email, private.enc_key()))) = lower(btrim(da.credential_email))
  LEFT JOIN public.subscriptions cs
    ON cs.id = ci.subscription_id
  WHERE public.has_role(auth.uid(), 'admin')
  GROUP BY da.id, da.service_name, da.credential_email, da.total_profiles, da.is_active, da.expiry_date;
$$;

REVOKE ALL ON FUNCTION public.get_provider_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_provider_stock() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_provider_stock() TO service_role;

-- resync_provider_password() leía _password/_email de provider_accounts
-- asumiendo texto plano: re-encriptaba _password (ahora ya vendría cifrado
-- ⇒ doble cifrado) y comparaba _email (ahora cifrado) contra el email ya
-- desencriptado de subscriptions (⇒ nunca matchea). Se desencriptan ambos
-- apenas se leen; el resto de la lógica queda igual.
CREATE OR REPLACE FUNCTION public.resync_provider_password(p_account_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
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

  SELECT credential_email, credential_password INTO _email, _password
  FROM provider_accounts WHERE id = p_account_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cuenta de proveedor no encontrada';
  END IF;

  _email := public._try_decrypt_legacy(_email, _enc_key);
  _password := public._try_decrypt_legacy(_password, _enc_key);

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

REVOKE ALL ON FUNCTION public.resync_provider_password(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resync_provider_password(uuid) TO authenticated, service_role;

-- Lectura admin de provider_accounts con credenciales desencriptadas.
-- Reemplaza el SELECT * directo que hacían StockSection.tsx,
-- useSubscriptionsAdminData.ts y useSalesData.ts (que ahora verían el
-- blob cifrado en vez del email/password real).
CREATE OR REPLACE FUNCTION public.get_provider_accounts_decrypted()
RETURNS TABLE(
  id uuid,
  service_name text,
  credential_email text,
  credential_password text,
  provider_id text,
  expiry_date date,
  notes text,
  is_active boolean,
  created_at timestamptz,
  updated_at timestamptz,
  total_profiles integer
)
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

  RETURN QUERY
  SELECT
    pa.id,
    pa.service_name,
    public._try_decrypt_legacy(pa.credential_email, _enc_key),
    public._try_decrypt_legacy(pa.credential_password, _enc_key),
    pa.provider_id,
    pa.expiry_date,
    pa.notes,
    pa.is_active,
    pa.created_at,
    pa.updated_at,
    pa.total_profiles
  FROM public.provider_accounts pa
  ORDER BY pa.created_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_provider_accounts_decrypted() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_provider_accounts_decrypted() TO authenticated, service_role;

-- Crear/editar cuenta de proveedor cifrando antes de guardar. Reemplaza el
-- .insert()/.update() directo de StockSection.tsx sobre credential_email/
-- credential_password.
CREATE OR REPLACE FUNCTION public.upsert_provider_account(
  _id uuid,
  _service_name text,
  _credential_email text,
  _credential_password text,
  _provider_id text,
  _expiry_date date,
  _notes text,
  _total_profiles integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
  _result_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF _id IS NULL THEN
    INSERT INTO public.provider_accounts (
      service_name, credential_email, credential_password, provider_id, expiry_date, notes, total_profiles
    ) VALUES (
      _service_name,
      CASE WHEN _credential_email IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_email, _enc_key), 'base64') END,
      CASE WHEN _credential_password IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64') END,
      _provider_id, _expiry_date, _notes, coalesce(_total_profiles, 1)
    )
    RETURNING id INTO _result_id;
  ELSE
    UPDATE public.provider_accounts SET
      service_name = _service_name,
      credential_email = CASE WHEN _credential_email IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_email, _enc_key), 'base64') END,
      credential_password = CASE WHEN _credential_password IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64') END,
      provider_id = _provider_id,
      expiry_date = _expiry_date,
      notes = _notes,
      total_profiles = coalesce(_total_profiles, 1),
      updated_at = now()
    WHERE id = _id
    RETURNING id INTO _result_id;
  END IF;

  RETURN _result_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.upsert_provider_account(uuid, text, text, text, text, date, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_provider_account(uuid, text, text, text, text, date, text, integer) TO authenticated, service_role;
