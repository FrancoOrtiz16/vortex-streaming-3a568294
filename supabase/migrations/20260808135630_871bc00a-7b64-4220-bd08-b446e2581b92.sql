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
  SELECT pa.id,
         pa.service_name,
         pa.credential_email,
         pa.total_profiles,
         pa.is_active,
         pa.expiry_date,
         count(s.id) FILTER (WHERE s.status = 'active') AS profiles_used,
         pa.total_profiles - count(s.id) FILTER (WHERE s.status = 'active') AS profiles_available
  FROM public.provider_accounts pa
  LEFT JOIN public.subscriptions s
    ON s.credential_email IS NOT NULL
   AND lower(btrim(public._try_decrypt_legacy(s.credential_email, private.enc_key()))) = lower(btrim(pa.credential_email))
  WHERE public.has_role(auth.uid(), 'admin')
  GROUP BY pa.id;
$$;

REVOKE ALL ON FUNCTION public.get_provider_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_provider_stock() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_provider_stock() TO service_role;

GRANT EXECUTE ON FUNCTION public.get_public_stock() TO anon;