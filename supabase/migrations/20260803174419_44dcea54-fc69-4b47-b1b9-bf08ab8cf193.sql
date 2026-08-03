INSERT INTO public.app_settings (key, value)
VALUES ('maintenance_mode', 'false')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_maintenance_mode()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT lower(value) = 'true' FROM public.app_settings WHERE key = 'maintenance_mode' LIMIT 1), false);
$$;

REVOKE ALL ON FUNCTION public.is_maintenance_mode() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_maintenance_mode() TO anon, authenticated, service_role;