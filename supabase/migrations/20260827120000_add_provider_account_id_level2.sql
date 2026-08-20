-- Nivel 2 del manejo de stock: reemplaza el matching por texto (comparar
-- emails desencriptados) por una relación real entre cada venta y la
-- cuenta de proveedor que la sirve.
--
-- 1. provider_account_id (FK real) en subscriptions y
--    combo_subscription_items.
-- 2. Backfill una sola vez: completa provider_account_id para las filas
--    que ya tienen credential_email asignado, matcheando contra
--    provider_accounts por email desencriptado (el mismo criterio que ya
--    usaban get_provider_stock/get_public_stock).
-- 3. set_subscription_credentials()/set_combo_item_credentials() (las
--    funciones que ya usa el admin para guardar credenciales) ahora
--    también vinculan provider_account_id automáticamente al guardar —
--    la experiencia de uso no cambia (el admin sigue tipeando el email),
--    pero de ahí en adelante cada asignación nueva queda correctamente
--    vinculada sin depender de comparar texto.
-- 4. get_provider_stock()/get_public_stock() cuentan "usado" con un COUNT
--    real por provider_account_id en vez de desencriptar y comparar
--    emails. El balde de "vendido pero sin asignar todavía" (Nivel 1) no
--    cambia — sigue siendo por credential_email IS NULL, porque ahí
--    todavía no existe ninguna cuenta elegida.
-- 5. resync_provider_password() reparte la contraseña por
--    provider_account_id en vez de por email, y ahora excluye
--    suscripciones canceladas/vencidas/rechazadas (antes las tocaba
--    igual).

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS provider_account_id uuid REFERENCES public.provider_accounts(id) ON DELETE SET NULL;

ALTER TABLE public.combo_subscription_items
  ADD COLUMN IF NOT EXISTS provider_account_id uuid REFERENCES public.provider_accounts(id) ON DELETE SET NULL;

DO $$
DECLARE
  _enc_key text := private.enc_key();
BEGIN
  UPDATE public.subscriptions s
  SET provider_account_id = pa.id
  FROM public.provider_accounts pa
  WHERE s.provider_account_id IS NULL
    AND s.credential_email IS NOT NULL
    AND lower(btrim(public._try_decrypt_legacy(s.credential_email, _enc_key)))
      = lower(btrim(public._try_decrypt_legacy(pa.credential_email, _enc_key)));

  UPDATE public.combo_subscription_items ci
  SET provider_account_id = pa.id
  FROM public.provider_accounts pa
  WHERE ci.provider_account_id IS NULL
    AND ci.credential_email IS NOT NULL
    AND lower(btrim(public._try_decrypt_legacy(ci.credential_email, _enc_key)))
      = lower(btrim(public._try_decrypt_legacy(pa.credential_email, _enc_key)));
END;
$$;

CREATE OR REPLACE FUNCTION public.set_subscription_credentials(_subscription_id uuid, _credential_email text, _credential_password text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
  _matched_account_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  UPDATE subscriptions
  SET credential_email = CASE
        WHEN _credential_email IS NOT NULL AND _credential_email != ''
        THEN encode(pgp_sym_encrypt(_credential_email, _enc_key), 'base64')
        ELSE credential_email
      END,
      credential_password = CASE
        WHEN _credential_password IS NOT NULL AND _credential_password != ''
        THEN encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64')
        ELSE credential_password
      END
  WHERE id = _subscription_id;

  -- Vincula con la cuenta de proveedor real cuyo email coincide (si el
  -- nuevo email pertenece a una cuenta compartida conocida). Si no
  -- matchea ninguna (Cuenta Completa, o un email fuera del pool),
  -- provider_account_id queda NULL — no rompe nada, simplemente esa fila
  -- sigue sin trackearse por FK.
  IF _credential_email IS NOT NULL AND _credential_email != '' THEN
    SELECT pa.id INTO _matched_account_id
    FROM public.provider_accounts pa
    WHERE lower(btrim(_credential_email)) = lower(btrim(public._try_decrypt_legacy(pa.credential_email, _enc_key)))
    LIMIT 1;

    UPDATE subscriptions
    SET provider_account_id = _matched_account_id
    WHERE id = _subscription_id;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_combo_item_credentials(_item_id uuid, _credential_email text, _credential_password text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
  _matched_account_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  UPDATE public.combo_subscription_items
  SET credential_email = CASE WHEN _credential_email IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_email, _enc_key), 'base64') END,
      credential_password = CASE WHEN _credential_password IS NULL THEN NULL ELSE encode(pgp_sym_encrypt(_credential_password, _enc_key), 'base64') END
  WHERE id = _item_id;

  IF _credential_email IS NOT NULL THEN
    SELECT pa.id INTO _matched_account_id
    FROM public.provider_accounts pa
    WHERE lower(btrim(_credential_email)) = lower(btrim(public._try_decrypt_legacy(pa.credential_email, _enc_key)))
    LIMIT 1;
  ELSE
    _matched_account_id := NULL;
  END IF;

  UPDATE public.combo_subscription_items
  SET provider_account_id = _matched_account_id
  WHERE id = _item_id;
END;
$function$;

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
  SELECT
    da.id,
    da.service_name,
    da.credential_email,
    da.total_profiles,
    da.is_active,
    da.expiry_date,
    da.force_available,
    (
      count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected'))
      + count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected'))
    ) AS profiles_used,
    CASE WHEN da.force_available THEN
      greatest(
        da.total_profiles - (
          count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected'))
          + count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected'))
        ),
        1
      )
    ELSE
      da.total_profiles - (
        count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected'))
        + count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected'))
      )
    END AS profiles_available
  FROM decrypted_accounts da
  LEFT JOIN public.subscriptions s ON s.provider_account_id = da.id
  LEFT JOIN public.combo_subscription_items ci ON ci.provider_account_id = da.id
  LEFT JOIN public.subscriptions cs ON cs.id = ci.subscription_id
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
    SELECT pa.id, pa.service_name, pa.total_profiles, pa.force_available
    FROM public.provider_accounts pa
    WHERE pa.is_active = true
  ),
  individual_usage AS (
    SELECT c.id, count(s.id) AS used
    FROM capacity c
    LEFT JOIN public.subscriptions s
      ON s.provider_account_id = c.id
     AND s.status NOT IN ('cancelled', 'expired', 'rejected')
    GROUP BY c.id
  ),
  combo_usage AS (
    SELECT c.id, count(m.id) AS used
    FROM capacity c
    LEFT JOIN (
      SELECT ci.id, ci.provider_account_id
      FROM public.combo_subscription_items ci
      JOIN public.subscriptions cs ON cs.id = ci.subscription_id
      WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')
        AND ci.provider_account_id IS NOT NULL
    ) m ON m.provider_account_id = c.id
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
  -- Demanda vendida que todavía no tiene ninguna credencial asignada
  -- (Nivel 1, sin cambios): no depende de provider_account_id porque acá
  -- todavía no existe ninguna cuenta elegida.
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

CREATE OR REPLACE FUNCTION public.resync_provider_password(p_account_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
  _password text;
  _affected integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT credential_password INTO _password FROM provider_accounts WHERE id = p_account_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cuenta de proveedor no encontrada';
  END IF;

  _password := public._try_decrypt_legacy(_password, _enc_key);
  IF _password IS NULL OR _password = '' THEN
    RAISE EXCEPTION 'La cuenta no tiene contraseña guardada';
  END IF;

  UPDATE subscriptions
  SET credential_password = encode(pgp_sym_encrypt(_password, _enc_key), 'base64'),
      updated_at = NOW()
  WHERE provider_account_id = p_account_id
    AND status NOT IN ('cancelled', 'expired', 'rejected');

  GET DIAGNOSTICS _affected = ROW_COUNT;
  RETURN _affected;
END;
$function$;

REVOKE ALL ON FUNCTION public.resync_provider_password(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resync_provider_password(uuid) TO authenticated, service_role;
