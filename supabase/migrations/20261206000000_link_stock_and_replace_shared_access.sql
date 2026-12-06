BEGIN;

CREATE OR REPLACE FUNCTION private.stock_accounts_by_access(p_service text, p_email text)
RETURNS uuid[]
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT coalesce(array_agg(pa.id), ARRAY[]::uuid[])
  FROM public.provider_accounts pa
  WHERE lower(btrim(pa.service_name)) = lower(btrim(p_service))
    AND lower(btrim(public._try_decrypt_legacy(pa.credential_email, private.enc_key()))) = lower(btrim(p_email));
$$;

-- A saved account ID takes precedence. An older access without a link can
-- only be identified by the same service and decoded email.
CREATE OR REPLACE FUNCTION private.sync_shared_stock_accesses(
  p_service text, p_old_email text, p_account uuid, p_match_unlinked boolean,
  p_new_email_encrypted text DEFAULT NULL, p_new_password_encrypted text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_key text := private.enc_key();
  v_replace boolean := p_new_email_encrypted IS NOT NULL OR p_new_password_encrypted IS NOT NULL;
  v_individual integer;
  v_combo integer;
BEGIN
  UPDATE public.subscriptions s
  SET provider_account_id = coalesce(p_account, s.provider_account_id),
      credential_email = coalesce(p_new_email_encrypted, s.credential_email),
      credential_password = coalesce(p_new_password_encrypted, s.credential_password),
      updated_at = now()
  WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
    AND NOT EXISTS (SELECT 1 FROM public.combo_subscription_items ci WHERE ci.subscription_id = s.id)
    AND lower(btrim(public._try_decrypt_legacy(s.credential_email, v_key))) = lower(btrim(p_old_email))
    AND (
      (v_replace AND s.provider_account_id = p_account)
      OR (p_match_unlinked AND s.provider_account_id IS NULL
        AND lower(btrim(s.service_name)) = lower(btrim(p_service))
        AND NOT EXISTS (SELECT 1 FROM public.services svc WHERE svc.id = s.service_id
          AND (svc.requires_email OR svc.requires_password)
          AND lower(btrim(s.requested_email)) = lower(btrim(p_old_email))))
    );
  GET DIAGNOSTICS v_individual = ROW_COUNT;

  UPDATE public.combo_subscription_items ci
  SET provider_account_id = coalesce(p_account, ci.provider_account_id),
      credential_email = coalesce(p_new_email_encrypted, ci.credential_email),
      credential_password = coalesce(p_new_password_encrypted, ci.credential_password),
      credentials_changed_at = CASE WHEN v_replace THEN now() ELSE ci.credentials_changed_at END
  FROM public.subscriptions parent
  WHERE parent.id = ci.subscription_id AND parent.status NOT IN ('cancelled', 'expired', 'rejected')
    AND ci.status NOT IN ('cancelled', 'expired', 'rejected')
    AND lower(btrim(public._try_decrypt_legacy(ci.credential_email, v_key))) = lower(btrim(p_old_email))
    AND (
      (v_replace AND ci.provider_account_id = p_account)
      OR (p_match_unlinked AND ci.provider_account_id IS NULL
        AND lower(btrim(ci.service_name)) = lower(btrim(p_service))
        AND NOT EXISTS (SELECT 1 FROM public.services svc WHERE svc.id = ci.service_id
          AND (svc.requires_email OR svc.requires_password)
          AND lower(btrim(parent.requested_email)) = lower(btrim(p_old_email))))
    );
  GET DIAGNOSTICS v_combo = ROW_COUNT;

  RETURN v_individual + v_combo;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.stock_accounts_by_access(text, text),
  private.sync_shared_stock_accesses(text, text, uuid, boolean, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.upsert_provider_account(
  _id uuid, _service_name text, _credential_email text, _credential_password text,
  _provider_id text, _expiry_date date, _notes text, _total_profiles integer, _force_available boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_key text;
  v_account public.provider_accounts%ROWTYPE;
  v_id uuid;
  v_old_email text;
  v_old_unique boolean;
  v_email text := nullif(btrim(_credential_email), '');
  v_encrypted_email text;
  v_encrypted_password text;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(), 'admin'), false) THEN
    RAISE EXCEPTION 'Solo un administrador puede guardar cuentas de Stock' USING ERRCODE = '42501';
  END IF;

  v_key := private.enc_key();
  IF v_email IS NOT NULL THEN v_encrypted_email := encode(pgp_sym_encrypt(v_email, v_key), 'base64'); END IF;
  IF _credential_password IS NOT NULL THEN
    v_encrypted_password := encode(pgp_sym_encrypt(_credential_password, v_key), 'base64');
  END IF;

  IF _id IS NULL THEN
    INSERT INTO public.provider_accounts (
      service_name, credential_email, credential_password, provider_id, expiry_date, notes, total_profiles, force_available
    ) VALUES (
      _service_name, v_encrypted_email, v_encrypted_password, _provider_id, _expiry_date, _notes,
      coalesce(_total_profiles, 1), coalesce(_force_available, false)
    ) RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_account FROM public.provider_accounts WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Cuenta de proveedor no encontrada'; END IF;
    v_old_email := nullif(btrim(public._try_decrypt_legacy(v_account.credential_email, v_key)), '');
    IF v_email IS NOT NULL AND v_old_email IS NOT NULL AND lower(v_email) <> lower(v_old_email) THEN
      IF EXISTS (SELECT 1 FROM unnest(private.stock_accounts_by_access(_service_name, v_email)) AS other(id)
        WHERE other.id <> _id) THEN
        RAISE EXCEPTION 'El correo nuevo ya está registrado en otra cuenta de Stock para ese servicio';
      END IF;
      v_old_unique := private.stock_accounts_by_access(v_account.service_name, v_old_email) = ARRAY[_id];
      PERFORM private.sync_shared_stock_accesses(v_account.service_name, v_old_email, _id, v_old_unique,
        v_encrypted_email, v_encrypted_password);
    END IF;

    UPDATE public.provider_accounts SET service_name = _service_name,
      credential_email = v_encrypted_email, credential_password = v_encrypted_password,
      provider_id = _provider_id, expiry_date = _expiry_date, notes = _notes,
      total_profiles = coalesce(_total_profiles, 1), force_available = coalesce(_force_available, false), updated_at = now()
    WHERE id = _id RETURNING id INTO v_id;
  END IF;

  IF v_email IS NOT NULL AND private.stock_accounts_by_access(_service_name, v_email) = ARRAY[v_id] THEN
    PERFORM private.sync_shared_stock_accesses(_service_name, v_email, v_id, true);
  END IF;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_replace_shared_subscription_access(
  p_subscription_id uuid, p_combo_item_id uuid, p_expected_email text, p_new_email text, p_new_password text
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_key text;
  v_access record;
  v_account public.provider_accounts%ROWTYPE;
  v_accounts uuid[];
  v_account_id uuid;
  v_service text;
  v_old_email text;
  v_new_email text := nullif(btrim(p_new_email), '');
  v_encrypted_email text;
  v_encrypted_password text;
  v_count integer;
  v_replaced boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(), 'admin'), false) THEN
    RAISE EXCEPTION 'Solo un administrador puede reemplazar accesos' USING ERRCODE = '42501';
  END IF;

  IF v_new_email IS NULL OR v_new_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Escribe un correo de reemplazo válido' USING ERRCODE = '22023';
  END IF;

  IF p_combo_item_id IS NULL THEN
    SELECT s.service_name, s.service_id, s.provider_account_id, s.credential_email, s.requested_email INTO v_access
    FROM public.subscriptions s
    WHERE s.id = p_subscription_id AND s.status NOT IN ('cancelled', 'expired', 'rejected')
      AND NOT EXISTS (SELECT 1 FROM public.combo_subscription_items ci WHERE ci.subscription_id = s.id)
    FOR UPDATE;
  ELSE
    SELECT ci.service_name, ci.service_id, ci.provider_account_id, ci.credential_email, parent.requested_email INTO v_access
    FROM public.combo_subscription_items ci JOIN public.subscriptions parent ON parent.id = ci.subscription_id
    WHERE parent.id = p_subscription_id AND ci.id = p_combo_item_id
      AND parent.status NOT IN ('cancelled', 'expired', 'rejected')
      AND ci.status NOT IN ('cancelled', 'expired', 'rejected')
    FOR UPDATE OF parent, ci;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'La suscripción o el servicio ya no está disponible para reemplazo'; END IF;

  v_key := private.enc_key();
  v_old_email := nullif(lower(btrim(public._try_decrypt_legacy(v_access.credential_email, v_key))), '');
  IF v_old_email IS NULL OR v_old_email IS DISTINCT FROM lower(btrim(p_expected_email)) THEN
    RAISE EXCEPTION 'El correo guardado cambió. Vuelve a abrir la suscripción y revisa el acceso';
  END IF;
  IF lower(v_new_email) = v_old_email THEN
    RAISE EXCEPTION 'El correo de reemplazo debe ser distinto al actual' USING ERRCODE = '22023';
  END IF;
  IF v_access.provider_account_id IS NULL AND EXISTS (SELECT 1 FROM public.services svc
    WHERE svc.id = v_access.service_id AND (svc.requires_email OR svc.requires_password)
      AND lower(btrim(v_access.requested_email)) = v_old_email) THEN
    RAISE EXCEPTION 'Este servicio usa acceso del cliente. Edítalo en su suscripción';
  END IF;

  v_account_id := v_access.provider_account_id;
  v_service := v_access.service_name;
  IF v_account_id IS NULL THEN
    v_accounts := private.stock_accounts_by_access(v_service, v_old_email);
    IF cardinality(v_accounts) > 1 THEN
      RAISE EXCEPTION 'Hay varias cuentas de Stock con ese correo y servicio. Revisa el vínculo antes de reemplazar';
    END IF;
    v_account_id := v_accounts[1];
  END IF;

  IF v_account_id IS NOT NULL THEN
    SELECT * INTO v_account FROM public.provider_accounts WHERE id = v_account_id FOR UPDATE;
    IF NOT FOUND OR lower(btrim(public._try_decrypt_legacy(v_account.credential_email, v_key))) IS DISTINCT FROM v_old_email THEN
      RAISE EXCEPTION 'El correo actual no coincide con la cuenta vinculada en Stock';
    END IF;
    v_service := v_account.service_name;
  END IF;

  IF EXISTS (SELECT 1 FROM unnest(private.stock_accounts_by_access(v_service, v_new_email)) AS other(id)
    WHERE other.id IS DISTINCT FROM v_account_id) THEN
    RAISE EXCEPTION 'El correo nuevo ya está registrado en otra cuenta de Stock para ese servicio';
  END IF;

  v_encrypted_email := encode(pgp_sym_encrypt(v_new_email, v_key), 'base64');
  IF nullif(p_new_password, '') IS NOT NULL THEN
    v_encrypted_password := encode(pgp_sym_encrypt(p_new_password, v_key), 'base64');
  END IF;

  IF v_account_id IS NOT NULL THEN
    -- This also picks up the historical access that initiated a replacement before it was linked.
    v_accounts := private.stock_accounts_by_access(v_service, v_old_email);
    UPDATE public.provider_accounts SET credential_email = v_encrypted_email,
      credential_password = coalesce(v_encrypted_password, credential_password), updated_at = now()
    WHERE id = v_account_id;
  END IF;

  v_count := private.sync_shared_stock_accesses(v_service, v_old_email, v_account_id,
    v_account_id IS NULL OR v_accounts = ARRAY[v_account_id], v_encrypted_email, v_encrypted_password);
  IF p_combo_item_id IS NULL THEN
    SELECT credential_email = v_encrypted_email INTO v_replaced
    FROM public.subscriptions WHERE id = p_subscription_id;
  ELSE
    SELECT credential_email = v_encrypted_email INTO v_replaced
    FROM public.combo_subscription_items WHERE id = p_combo_item_id;
  END IF;
  IF v_replaced IS NOT TRUE THEN
    RAISE EXCEPTION 'No se pudo identificar el acceso compartido para esta suscripción';
  END IF;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_provider_account(uuid, text, text, text, text, date, text, integer, boolean),
  public.admin_replace_shared_subscription_access(uuid, uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_provider_account(uuid, text, text, text, text, date, text, integer, boolean),
  public.admin_replace_shared_subscription_access(uuid, uuid, text, text, text) TO authenticated;

-- Restore links for accounts saved before this migration without modifying the credentials.
WITH account_keys AS MATERIALIZED (
  SELECT id, lower(btrim(service_name)) AS service_key,
    nullif(lower(btrim(public._try_decrypt_legacy(credential_email, private.enc_key()))), '') AS email_key
  FROM public.provider_accounts
), unique_accounts AS MATERIALIZED (
  SELECT service_key, email_key, (array_agg(id))[1] AS id
  FROM account_keys WHERE email_key IS NOT NULL GROUP BY service_key, email_key HAVING count(*) = 1
), linked_subscriptions AS (
  UPDATE public.subscriptions s SET provider_account_id = a.id
  FROM unique_accounts a
  WHERE s.provider_account_id IS NULL AND s.status NOT IN ('cancelled', 'expired', 'rejected')
    AND NOT EXISTS (SELECT 1 FROM public.combo_subscription_items ci WHERE ci.subscription_id = s.id)
    AND lower(btrim(s.service_name)) = a.service_key
    AND lower(btrim(public._try_decrypt_legacy(s.credential_email, private.enc_key()))) = a.email_key
    AND NOT EXISTS (SELECT 1 FROM public.services svc WHERE svc.id = s.service_id
      AND (svc.requires_email OR svc.requires_password) AND lower(btrim(s.requested_email)) = a.email_key)
)
UPDATE public.combo_subscription_items ci SET provider_account_id = a.id
FROM unique_accounts a, public.subscriptions parent
WHERE ci.provider_account_id IS NULL AND ci.status NOT IN ('cancelled', 'expired', 'rejected')
  AND parent.id = ci.subscription_id AND parent.status NOT IN ('cancelled', 'expired', 'rejected')
  AND lower(btrim(ci.service_name)) = a.service_key
  AND lower(btrim(public._try_decrypt_legacy(ci.credential_email, private.enc_key()))) = a.email_key
  AND NOT EXISTS (SELECT 1 FROM public.services svc WHERE svc.id = ci.service_id
    AND (svc.requires_email OR svc.requires_password) AND lower(btrim(parent.requested_email)) = a.email_key);

NOTIFY pgrst, 'reload schema';

COMMIT;
