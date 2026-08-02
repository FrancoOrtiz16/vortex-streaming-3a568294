-- 1. Harden reset_user_password (admin-only + restricted EXECUTE)
CREATE OR REPLACE FUNCTION public.reset_user_password(target_user_id uuid, new_password text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'extensions'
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

REVOKE ALL ON FUNCTION public.reset_user_password(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_user_password(uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.delete_user_by_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user_by_id(uuid) TO authenticated, service_role;

-- 2. Revoke anon EXECUTE on SECURITY DEFINER functions not needed publicly
REVOKE ALL ON FUNCTION public.get_public_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_public_stock() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_top_selling_services(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_top_selling_services(integer, integer) TO authenticated, service_role;

-- internal decrypt helper must never be callable directly
REVOKE ALL ON FUNCTION public._try_decrypt_legacy(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._try_decrypt_legacy(text, text) TO service_role;

-- 3. Restrict app_settings reads for non-admin authenticated users to public keys only
DROP POLICY IF EXISTS "Authenticated users can view settings" ON public.app_settings;
CREATE POLICY "Authenticated users can view public settings"
ON public.app_settings
FOR SELECT
TO authenticated
USING (
  key IN (
    'usd_ves_rate',
    'admin_whatsapp',
    'discount_min_items',
    'discount_percentage',
    'terms_and_conditions',
    'push_notification'
  )
  OR public.has_role(auth.uid(), 'admin')
);