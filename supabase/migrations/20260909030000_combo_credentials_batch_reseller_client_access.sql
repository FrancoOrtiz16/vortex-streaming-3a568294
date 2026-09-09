-- get_combo_items_credentials_batch() solo la podía llamar un admin
-- (RAISE EXCEPTION 'Not authorized' para cualquier otro rol). Por eso
-- ResellerDashboard.tsx y ClientDashboard.tsx no la podían reusar y en vez
-- de eso llaman get_combo_items_credentials (singular) una vez POR CADA
-- suscripción combo del usuario — el mismo N+1 que ya se corrigió acá para
-- el admin, sin corregir para reseller/cliente.
--
-- Fix: en vez de exigir rol admin, cada fila se filtra por dueño real
-- (`subscriptions.user_id = auth.uid()`) salvo que el caller sea admin (ve
-- todo lo que pida, sin cambios de comportamiento para el panel admin). De
-- paso se agregan las columnas que ResellerDashboard/ClientDashboard
-- necesitan y que esta RPC no traía (service_name, credential_password,
-- profile_name, profile_pin) — el panel admin las ignora, así que no es
-- un cambio disruptivo para su uso actual.

-- CREATE OR REPLACE no puede cambiar las columnas de un RETURNS TABLE(...)
-- existente (error 42P13) — hay que borrar la versión vieja primero.
DROP FUNCTION IF EXISTS public.get_combo_items_credentials_batch(uuid[]);

CREATE FUNCTION public.get_combo_items_credentials_batch(_subscription_ids uuid[])
RETURNS TABLE(
  subscription_id uuid,
  id uuid,
  service_name text,
  credential_email text,
  credential_password text,
  profile_name text,
  profile_pin text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
  _caller_is_admin boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  _caller_is_admin := public.has_role(auth.uid(), 'admin');

  RETURN QUERY
  SELECT
    ci.subscription_id,
    ci.id,
    ci.service_name,
    public._try_decrypt_legacy(ci.credential_email, _enc_key),
    public._try_decrypt_legacy(ci.credential_password, _enc_key),
    ci.profile_name,
    ci.profile_pin
  FROM public.combo_subscription_items ci
  JOIN public.subscriptions s ON s.id = ci.subscription_id
  WHERE ci.subscription_id = ANY(_subscription_ids)
    AND (_caller_is_admin OR s.user_id = auth.uid());
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_combo_items_credentials_batch(uuid[]) TO authenticated;
