-- 20260825120000_add_force_available_to_provider_accounts.sql falló:
-- Postgres no permite cambiar la lista de columnas de un RETURNS TABLE(...)
-- con CREATE OR REPLACE — hay que borrar la función primero (el editor de
-- Supabase corre todo el archivo como una sola transacción, así que
-- probablemente ni el ALTER TABLE quedó aplicado). Este archivo repite todo
-- de forma segura: el ALTER es idempotente, y las dos funciones cuyo
-- RETURNS TABLE cambió (agregan la columna force_available) se borran
-- explícitamente antes de recrearlas.
ALTER TABLE public.provider_accounts
  ADD COLUMN IF NOT EXISTS force_available boolean NOT NULL DEFAULT false;

DROP FUNCTION IF EXISTS public.get_provider_accounts_decrypted();

CREATE FUNCTION public.get_provider_accounts_decrypted()
RETURNS TABLE(
  id uuid,
  service_name text,
  credential_email text,
  credential_password text,
  provider_id text,
  expiry_date date,
  notes text,
  is_active boolean,
  force_available boolean,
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
    pa.force_available,
    pa.created_at,
    pa.updated_at,
    pa.total_profiles
  FROM public.provider_accounts pa
  ORDER BY pa.created_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_provider_accounts_decrypted() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_provider_accounts_decrypted() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.upsert_provider_account(
  _id uuid,
  _service_name text,
  _credential_email text,
  _credential_password text,
  _provider_id text,
  _expiry_date date,
  _notes text,
  _total_profiles integer,
  _force_available boolean DEFAULT false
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
      service_name, credential_email, credential_password, provider_id, expiry_date, notes, total_profiles, force_available
    ) VALUES (
      _service_name,
      CASE WHEN _credential_email IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_email, _enc_key), 'base64') END,
      CASE WHEN _credential_password IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64') END,
      _provider_id, _expiry_date, _notes, coalesce(_total_profiles, 1), coalesce(_force_available, false)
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
      force_available = coalesce(_force_available, false),
      updated_at = now()
    WHERE id = _id
    RETURNING id INTO _result_id;
  END IF;

  RETURN _result_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.upsert_provider_account(uuid, text, text, text, text, date, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_provider_account(uuid, text, text, text, text, date, text, integer, boolean) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.get_provider_stock();

CREATE FUNCTION public.get_provider_stock()
RETURNS TABLE(
  id uuid,
  service_name text,
  credential_email text,
  total_profiles integer,
  is_active boolean,
  expiry_date date,
  force_available boolean,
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
      pa.expiry_date,
      pa.force_available
    FROM public.provider_accounts pa
  )
  SELECT da.id,
         da.service_name,
         da.credential_email,
         da.total_profiles,
         da.is_active,
         da.expiry_date,
         da.force_available,
         (count(DISTINCT s.id) FILTER (WHERE s.status = 'active')
           + count(DISTINCT ci.id) FILTER (WHERE cs.status = 'active')) AS profiles_used,
         CASE WHEN da.force_available THEN
           greatest(
             da.total_profiles - (count(DISTINCT s.id) FILTER (WHERE s.status = 'active')
               + count(DISTINCT ci.id) FILTER (WHERE cs.status = 'active')),
             1
           )
         ELSE
           da.total_profiles - (count(DISTINCT s.id) FILTER (WHERE s.status = 'active')
             + count(DISTINCT ci.id) FILTER (WHERE cs.status = 'active'))
         END AS profiles_available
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
  GROUP BY da.id, da.service_name, da.credential_email, da.total_profiles, da.is_active, da.expiry_date, da.force_available;
$$;

REVOKE ALL ON FUNCTION public.get_provider_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_provider_stock() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_provider_stock() TO service_role;

CREATE OR REPLACE FUNCTION public.get_public_stock()
RETURNS TABLE(service_name text, profiles_available bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
  WITH capacity AS (
    SELECT
      pa.id,
      pa.service_name,
      pa.total_profiles,
      pa.force_available,
      public._try_decrypt_legacy(pa.credential_email, private.enc_key()) AS credential_email
    FROM public.provider_accounts pa
    WHERE pa.is_active = true
  ),
  individual_matches AS (
    SELECT s.id, s.credential_email
    FROM public.subscriptions s
    WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
      AND s.credential_email IS NOT NULL
  ),
  combo_matches AS (
    SELECT ci.id, ci.credential_email
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')
      AND ci.credential_email IS NOT NULL
  ),
  individual_usage AS (
    SELECT c.id, count(m.id) AS used
    FROM capacity c
    LEFT JOIN individual_matches m
      ON lower(btrim(public._try_decrypt_legacy(m.credential_email, private.enc_key()))) = lower(btrim(c.credential_email))
    GROUP BY c.id
  ),
  combo_usage AS (
    SELECT c.id, count(m.id) AS used
    FROM capacity c
    LEFT JOIN combo_matches m
      ON lower(btrim(public._try_decrypt_legacy(m.credential_email, private.enc_key()))) = lower(btrim(c.credential_email))
    GROUP BY c.id
  ),
  by_name AS (
    SELECT
      c.service_name,
      sum(c.total_profiles) AS total_profiles,
      sum(coalesce(iu.used, 0)) AS individual_used,
      sum(coalesce(cu.used, 0)) AS combo_used,
      bool_or(c.force_available) AS force_available
    FROM capacity c
    LEFT JOIN individual_usage iu ON iu.id = c.id
    LEFT JOIN combo_usage cu ON cu.id = c.id
    GROUP BY c.service_name
  ),
  pending_individual AS (
    SELECT s.service_name, count(*) AS pending_count
    FROM public.subscriptions s
    LEFT JOIN public.services sv ON sv.id = s.service_id
    WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
      AND s.credential_email IS NULL
      AND (
        sv.account_type IS NULL
        OR lower(sv.account_type) LIKE '%perfil%'
        OR lower(sv.account_type) LIKE '%pantalla%'
      )
    GROUP BY s.service_name
  ),
  pending_combo AS (
    SELECT ci.service_name, count(*) AS pending_count
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    LEFT JOIN public.services sv ON sv.id = ci.service_id
    WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')
      AND ci.credential_email IS NULL
      AND (
        sv.account_type IS NULL
        OR lower(sv.account_type) LIKE '%perfil%'
        OR lower(sv.account_type) LIKE '%pantalla%'
      )
    GROUP BY ci.service_name
  ),
  pending_by_name AS (
    SELECT service_name, sum(pending_count) AS pending_count
    FROM (
      SELECT * FROM pending_individual
      UNION ALL
      SELECT * FROM pending_combo
    ) p
    GROUP BY service_name
  )
  SELECT
    bn.service_name,
    CASE WHEN bn.force_available THEN
      greatest(bn.total_profiles - bn.individual_used - bn.combo_used - coalesce(pn.pending_count, 0), 1)
    ELSE
      bn.total_profiles - bn.individual_used - bn.combo_used - coalesce(pn.pending_count, 0)
    END AS profiles_available
  FROM by_name bn
  LEFT JOIN pending_by_name pn
    ON lower(btrim(pn.service_name)) = lower(btrim(bn.service_name));
$function$;
