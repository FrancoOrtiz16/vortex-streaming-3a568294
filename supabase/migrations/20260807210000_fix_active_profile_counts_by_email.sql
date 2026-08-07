-- Corrige get_active_profile_counts_by_email: comparaba el correo en texto
-- plano de provider_costs.account_email contra subscriptions.credential_email,
-- pero esa columna está cifrada (pgp_sym_encrypt + base64, ver migración
-- 20260502165608). La comparación nunca coincidía, así que los productos
-- tipo "Cuenta" siempre mostraban 0 perfiles activos en Costos de Proveedor.
-- Esta función no estaba documentada en ninguna migración anterior (existía
-- solo en la base de datos real); se recrea aquí desencriptando con el mismo
-- helper _try_decrypt_legacy usado por resync_provider_password, que además
-- soporta correos legacy guardados sin cifrar.

DROP FUNCTION IF EXISTS public.get_active_profile_counts_by_email(text[]);

CREATE FUNCTION public.get_active_profile_counts_by_email(p_emails text[])
RETURNS TABLE(account_email text, active_count bigint)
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
  WITH active_subs AS (
    SELECT lower(trim(public._try_decrypt_legacy(s.credential_email, _enc_key))) AS decrypted_email
    FROM subscriptions s
    WHERE s.status = 'active'
      AND s.credential_email IS NOT NULL
  )
  SELECT e.email AS account_email, COUNT(a.decrypted_email) AS active_count
  FROM unnest(p_emails) AS e(email)
  LEFT JOIN active_subs a ON a.decrypted_email = lower(trim(e.email))
  GROUP BY e.email;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_active_profile_counts_by_email(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_profile_counts_by_email(text[]) TO authenticated;
