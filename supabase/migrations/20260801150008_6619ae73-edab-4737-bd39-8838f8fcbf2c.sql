-- 1. Private secret store for the credentials encryption key
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.app_secrets (
  key text PRIMARY KEY,
  value text NOT NULL
);
REVOKE ALL ON private.app_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.app_secrets TO service_role;
ALTER TABLE private.app_secrets ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.enc_key()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'private'
AS $$
DECLARE _v text;
BEGIN
  SELECT value INTO _v FROM private.app_secrets WHERE key = 'credentials_key';
  IF _v IS NULL OR _v = '' THEN
    RAISE EXCEPTION 'Encryption key is not configured';
  END IF;
  RETURN _v;
END;
$$;
REVOKE ALL ON FUNCTION private.enc_key() FROM PUBLIC, anon, authenticated;

-- 2. Drop debug helpers with hardcoded keys
DROP FUNCTION IF EXISTS public._debug_check_decrypt(text);
DROP FUNCTION IF EXISTS public._diag_is_valid_encrypted(text, text);

-- 3. Rewrite functions to source the key from the private store
CREATE OR REPLACE FUNCTION public._try_decrypt_legacy(val text, key text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
BEGIN
  IF val IS NULL OR val = '' THEN RETURN val; END IF;
  RETURN pgp_sym_decrypt(decode(val, 'base64'), key);
EXCEPTION WHEN OTHERS THEN
  RETURN val;
END;
$$;

CREATE OR REPLACE FUNCTION public.find_subscription_by_code(p_code text)
RETURNS TABLE(id uuid, service_name text, credential_email text, profile_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY
  SELECT s.id, s.service_name,
    CASE WHEN s.credential_email IS NOT NULL
      THEN pgp_sym_decrypt(decode(s.credential_email, 'base64'), _enc_key) ELSE NULL END,
    s.profile_name
  FROM subscriptions s
  WHERE UPPER(LEFT(s.id::text, 8)) = UPPER(REPLACE(TRIM(p_code), 'VORTEX-', ''))
  LIMIT 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_active_profile_counts_by_email(p_emails text[])
RETURNS TABLE(account_email text, active_count bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY
  SELECT e.email, COUNT(s.id)
  FROM unnest(p_emails) AS e(email)
  LEFT JOIN subscriptions s
    ON s.status = 'active' AND s.credential_email IS NOT NULL
    AND pgp_sym_decrypt(decode(s.credential_email, 'base64'), _enc_key) = e.email
  GROUP BY e.email;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_combo_items_credentials(_subscription_id uuid)
RETURNS TABLE(id uuid, service_name text, credential_email text, credential_password text, profile_name text, profile_pin text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key(); _owner_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT s.user_id INTO _owner_id FROM public.subscriptions s WHERE s.id = _subscription_id;
  IF _owner_id IS NULL THEN RAISE EXCEPTION 'Subscription not found'; END IF;
  IF _owner_id != auth.uid() AND NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY
  SELECT ci.id, ci.service_name,
    public._try_decrypt_legacy(ci.credential_email, _enc_key),
    public._try_decrypt_legacy(ci.credential_password, _enc_key),
    ci.profile_name, ci.profile_pin
  FROM combo_subscription_items ci
  WHERE ci.subscription_id = _subscription_id
  ORDER BY ci.sort_order ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_latest_credential_change(_subscription_id uuid)
RETURNS TABLE(old_email text, new_email text, new_password text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key(); _row record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT cc.old_email, cc.new_email, cc.new_password INTO _row
  FROM credential_changes cc WHERE cc.subscription_id = _subscription_id
  ORDER BY cc.created_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;
  RETURN QUERY SELECT
    public._try_decrypt_legacy(_row.old_email, _enc_key),
    public._try_decrypt_legacy(_row.new_email, _enc_key),
    public._try_decrypt_legacy(_row.new_password, _enc_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_pending_credential_changes(_subscription_ids uuid[])
RETURNS TABLE(id uuid, subscription_id uuid, old_email text, new_email text, new_password text, created_at timestamp with time zone, notified_at timestamp with time zone)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  RETURN QUERY
  SELECT cc.id, cc.subscription_id,
    public._try_decrypt_legacy(cc.old_email, _enc_key),
    public._try_decrypt_legacy(cc.new_email, _enc_key),
    public._try_decrypt_legacy(cc.new_password, _enc_key),
    cc.created_at, cc.notified_at
  FROM credential_changes cc
  JOIN subscriptions s ON s.id = cc.subscription_id
  WHERE cc.subscription_id = ANY(_subscription_ids)
    AND cc.notified_at IS NULL
    AND (s.user_id = auth.uid() OR has_role(auth.uid(),'admin'))
  ORDER BY cc.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_subscription_cost_batch(p_subscription_ids uuid[])
RETURNS TABLE(subscription_id uuid, costo numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY
  WITH target_subs AS (
    SELECT s.id, s.service_id,
      CASE WHEN s.credential_email IS NOT NULL
        THEN pgp_sym_decrypt(decode(s.credential_email, 'base64'), _enc_key) ELSE NULL END AS decrypted_email
    FROM subscriptions s WHERE s.id = ANY(p_subscription_ids)
  ),
  profile_cost AS (
    SELECT ts.id AS subscription_id, pc.cost_per_profile AS costo
    FROM target_subs ts
    JOIN provider_costs pc ON pc.service_id = ts.service_id AND pc.tipo = 'profile' AND pc.is_active = true
  ),
  account_active_counts AS (
    SELECT pc.account_email, pc.cost_per_account,
      (SELECT COUNT(*) FROM subscriptions s2
        WHERE s2.status = 'active' AND s2.credential_email IS NOT NULL
          AND pgp_sym_decrypt(decode(s2.credential_email, 'base64'), _enc_key) = pc.account_email) AS active_count
    FROM provider_costs pc WHERE pc.tipo = 'account' AND pc.is_active = true
  ),
  account_cost AS (
    SELECT ts.id AS subscription_id,
      CASE WHEN aac.active_count > 0 THEN aac.cost_per_account / aac.active_count ELSE NULL END AS costo
    FROM target_subs ts JOIN account_active_counts aac ON aac.account_email = ts.decrypted_email
  )
  SELECT * FROM profile_cost UNION ALL SELECT * FROM account_cost;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_subscription_credentials(_subscription_id uuid)
RETURNS TABLE(credential_email text, credential_password text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key(); _sub record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT s.user_id, s.credential_email AS enc_email, s.credential_password AS enc_pass
  INTO _sub FROM subscriptions s WHERE s.id = _subscription_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Subscription not found'; END IF;
  IF _sub.user_id != auth.uid() AND NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY SELECT
    CASE WHEN _sub.enc_email IS NOT NULL THEN pgp_sym_decrypt(decode(_sub.enc_email, 'base64'), _enc_key) ELSE NULL END,
    CASE WHEN _sub.enc_pass IS NOT NULL THEN pgp_sym_decrypt(decode(_sub.enc_pass, 'base64'), _enc_key) ELSE NULL END;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_subscription_profit_batch(p_subscription_ids uuid[])
RETURNS TABLE(subscription_id uuid, ganancia numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY
  WITH target_subs AS (
    SELECT s.id, s.service_id,
      CASE WHEN s.credential_email IS NOT NULL
        THEN pgp_sym_decrypt(decode(s.credential_email, 'base64'), _enc_key) ELSE NULL END AS decrypted_email
    FROM subscriptions s WHERE s.id = ANY(p_subscription_ids)
  ),
  account_active_counts AS (
    SELECT pc.account_email, pc.cost_per_account,
      (SELECT COUNT(*) FROM subscriptions s2
        WHERE s2.status = 'active' AND s2.credential_email IS NOT NULL
          AND pgp_sym_decrypt(decode(s2.credential_email, 'base64'), _enc_key) = pc.account_email) AS active_count
    FROM provider_costs pc WHERE pc.tipo = 'account' AND pc.is_active = true
  )
  SELECT ts.id AS subscription_id,
    CASE WHEN aac.active_count > 0 AND sv.price IS NOT NULL
      THEN sv.price - (aac.cost_per_account / aac.active_count) ELSE NULL END AS ganancia
  FROM target_subs ts
  JOIN account_active_counts aac ON aac.account_email = ts.decrypted_email
  LEFT JOIN services sv ON sv.id = ts.service_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_subscriptions_credentials_batch(_subscription_ids uuid[])
RETURNS TABLE(id uuid, credential_email text, credential_password text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  RETURN QUERY
  SELECT s.id,
    CASE WHEN s.credential_email IS NOT NULL THEN pgp_sym_decrypt(decode(s.credential_email,'base64'), _enc_key) ELSE NULL END,
    CASE WHEN s.credential_password IS NOT NULL THEN pgp_sym_decrypt(decode(s.credential_password,'base64'), _enc_key) ELSE NULL END
  FROM subscriptions s
  WHERE s.id = ANY(_subscription_ids) AND (s.user_id = auth.uid() OR has_role(auth.uid(),'admin'));
END;
$$;

CREATE OR REPLACE FUNCTION public.resync_provider_password(p_account_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key(); _email text; _password text; _affected integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT credential_email, credential_password INTO _email, _password
  FROM provider_accounts WHERE id = p_account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cuenta de proveedor no encontrada'; END IF;
  IF _password IS NULL OR _password = '' THEN RAISE EXCEPTION 'La cuenta no tiene contraseña guardada'; END IF;
  UPDATE subscriptions
  SET credential_password = encode(pgp_sym_encrypt(_password, _enc_key), 'base64'), updated_at = NOW()
  WHERE public._try_decrypt_legacy(credential_email, _enc_key) = _email;
  GET DIAGNOSTICS _affected = ROW_COUNT;
  RETURN _affected;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_combo_item_credentials(_item_id uuid, _credential_email text, _credential_password text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  UPDATE public.combo_subscription_items
  SET credential_email = CASE WHEN _credential_email IS NULL THEN NULL
        ELSE encode(pgp_sym_encrypt(_credential_email, _enc_key), 'base64') END,
      credential_password = CASE WHEN _credential_password IS NULL THEN NULL
        ELSE encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64') END
  WHERE id = _item_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_subscription_credentials(_subscription_id uuid, _credential_email text, _credential_password text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;
  UPDATE subscriptions
  SET credential_email = CASE WHEN _credential_email IS NOT NULL AND _credential_email != ''
        THEN encode(pgp_sym_encrypt(_credential_email, _enc_key), 'base64') ELSE credential_email END,
      credential_password = CASE WHEN _credential_password IS NOT NULL AND _credential_password != ''
        THEN encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64') ELSE credential_password END
  WHERE id = _subscription_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_provider_password()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
DECLARE _enc_key text := private.enc_key();
BEGIN
  IF OLD.credential_password IS DISTINCT FROM NEW.credential_password
     OR OLD.credential_email IS DISTINCT FROM NEW.credential_email THEN
    UPDATE public.subscriptions
    SET credential_password = encode(pgp_sym_encrypt(NEW.credential_password, _enc_key), 'base64'), updated_at = NOW()
    WHERE public._try_decrypt_legacy(credential_email, _enc_key) = OLD.credential_email;
  END IF;
  RETURN NEW;
END;
$$;

-- 4. search_path hardening + admin guards on remaining functions
CREATE OR REPLACE FUNCTION public.get_default_tenant_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT user_id FROM tenant_owners WHERE is_super_admin = true LIMIT 1; $$;

CREATE OR REPLACE FUNCTION public.fix_category_name()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.category ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT name INTO NEW.category FROM categories WHERE id::text = NEW.category;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.track_credential_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF (OLD.credential_email IS DISTINCT FROM NEW.credential_email) OR
     (OLD.credential_password IS DISTINCT FROM NEW.credential_password) THEN
    INSERT INTO credential_changes (subscription_id, changed_by, old_email, new_email, password_changed, new_password)
    VALUES (NEW.id, auth.uid(),
      CASE WHEN OLD.credential_email IS DISTINCT FROM NEW.credential_email THEN OLD.credential_email ELSE NULL END,
      CASE WHEN OLD.credential_email IS DISTINCT FROM NEW.credential_email THEN NEW.credential_email ELSE NULL END,
      OLD.credential_password IS DISTINCT FROM NEW.credential_password,
      CASE WHEN OLD.credential_password IS DISTINCT FROM NEW.credential_password THEN NEW.credential_password ELSE NULL END);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_user_by_id(target_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','auth'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  DELETE FROM auth.users WHERE id = target_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_user_password(target_user_id uuid, new_password text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','auth','extensions'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF new_password IS NULL OR length(new_password) < 8 THEN
    RAISE EXCEPTION 'Password must be at least 8 characters';
  END IF;
  UPDATE auth.users
  SET encrypted_password = extensions.crypt(new_password, extensions.gen_salt('bf'))
  WHERE id = target_user_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reset_user_password(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_user_by_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_user_password(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_by_id(uuid) TO authenticated;

-- 5. RLS on tenant_owners and admin_user_deletions
GRANT SELECT ON public.tenant_owners TO authenticated;
GRANT ALL ON public.tenant_owners TO service_role;
ALTER TABLE public.tenant_owners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage tenant owners" ON public.tenant_owners;
CREATE POLICY "Admins manage tenant owners" ON public.tenant_owners
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR user_id = auth.uid())
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_user_deletions TO authenticated;
GRANT ALL ON public.admin_user_deletions TO service_role;
ALTER TABLE public.admin_user_deletions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage user deletions" ON public.admin_user_deletions;
CREATE POLICY "Admins manage user deletions" ON public.admin_user_deletions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 6. Storage: remove public receipt access and unscoped uploads
DROP POLICY IF EXISTS "Anyone can view receipts" ON storage.objects;
DROP POLICY IF EXISTS "Acceso público a receipts" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload receipts" ON storage.objects;
DROP POLICY IF EXISTS "Usuarios autenticados pueden subir" ON storage.objects;

-- 7. provider_stock: admin-only + safe public stock RPC
DROP VIEW IF EXISTS public.provider_stock;
CREATE VIEW public.provider_stock
WITH (security_invoker = true) AS
SELECT pa.id, pa.service_name, pa.credential_email, pa.total_profiles, pa.is_active, pa.expiry_date,
  count(s.id) FILTER (WHERE s.status = 'active') AS profiles_used,
  pa.total_profiles - count(s.id) FILTER (WHERE s.status = 'active') AS profiles_available
FROM public.provider_accounts pa
LEFT JOIN public.subscriptions s
  ON s.credential_email IS NOT NULL
 AND public._try_decrypt_legacy(s.credential_email, private.enc_key()) = pa.credential_email
GROUP BY pa.id;

REVOKE ALL ON public.provider_stock FROM anon;
GRANT SELECT ON public.provider_stock TO authenticated;
GRANT ALL ON public.provider_stock TO service_role;

CREATE OR REPLACE FUNCTION public.get_public_stock()
RETURNS TABLE(service_name text, profiles_available bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public','extensions'
AS $$
  SELECT pa.service_name,
    pa.total_profiles - count(s.id) FILTER (WHERE s.status = 'active') AS profiles_available
  FROM public.provider_accounts pa
  LEFT JOIN public.subscriptions s
    ON s.credential_email IS NOT NULL
   AND public._try_decrypt_legacy(s.credential_email, private.enc_key()) = pa.credential_email
  WHERE pa.is_active = true
  GROUP BY pa.id, pa.service_name, pa.total_profiles;
$$;
GRANT EXECUTE ON FUNCTION public.get_public_stock() TO anon, authenticated;

-- 8. Block anonymous execution of privileged SECURITY DEFINER routines
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
      AND p.proname NOT IN ('get_public_reviews','get_top_selling_services','get_public_stock','handle_new_user')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
  END LOOP;
END;
$$;