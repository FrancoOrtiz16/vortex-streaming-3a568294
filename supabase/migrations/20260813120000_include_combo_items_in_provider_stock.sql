-- get_provider_stock() solo contaba perfiles usados a partir de subscriptions.credential_email,
-- así que cuando la cuenta de un proveedor (p.ej. una cuenta de Netflix) se usa dentro de un
-- combo (guardado en combo_subscription_items, con su propio credential_email cifrado y su
-- propia suscripción padre en subscriptions), ese uso era invisible en "Cuentas de Proveedor":
-- el stock mostraba menos perfiles vinculados de los que realmente había en uso.
-- Se suma ahora el conteo de combo_subscription_items cuyo credential_email coincide con la
-- cuenta y cuya suscripción padre (combo) está activa.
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
         (count(DISTINCT s.id) FILTER (WHERE s.status = 'active')
           + count(DISTINCT ci.id) FILTER (WHERE cs.status = 'active')) AS profiles_used,
         pa.total_profiles - (count(DISTINCT s.id) FILTER (WHERE s.status = 'active')
           + count(DISTINCT ci.id) FILTER (WHERE cs.status = 'active')) AS profiles_available
  FROM public.provider_accounts pa
  LEFT JOIN public.subscriptions s
    ON s.credential_email IS NOT NULL
   AND lower(btrim(public._try_decrypt_legacy(s.credential_email, private.enc_key()))) = lower(btrim(pa.credential_email))
  LEFT JOIN public.combo_subscription_items ci
    ON ci.credential_email IS NOT NULL
   AND lower(btrim(public._try_decrypt_legacy(ci.credential_email, private.enc_key()))) = lower(btrim(pa.credential_email))
  LEFT JOIN public.subscriptions cs
    ON cs.id = ci.subscription_id
  WHERE public.has_role(auth.uid(), 'admin')
  GROUP BY pa.id;
$$;

REVOKE ALL ON FUNCTION public.get_provider_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_provider_stock() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_provider_stock() TO service_role;
