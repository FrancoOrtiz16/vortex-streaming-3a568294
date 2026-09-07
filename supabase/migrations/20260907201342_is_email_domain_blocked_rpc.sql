-- El trigger trg_validate_signup_email (ver
-- block_disposable_signup_emails.sql) SÍ bloquea el registro con
-- dominios desechables, pero Supabase Auth nunca expone al cliente el
-- texto del RAISE EXCEPTION de un trigger sobre auth.users: cualquier
-- error de un trigger ahí se generaliza como "Database error saving new
-- user", así que el usuario ve un mensaje genérico sin explicación.
--
-- Esta función deja consultar el mismo blocklist ANTES de llamar a
-- signUp, para mostrar un mensaje claro en el formulario y nunca llegar
-- a disparar ese error genérico en el flujo normal. El trigger se deja
-- como está: sigue siendo la barrera real para quien se salte este
-- chequeo (OAuth, API directa).

CREATE OR REPLACE FUNCTION public.is_email_domain_blocked(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.blocked_email_domains
    WHERE domain = lower(split_part(p_email, '@', 2))
  );
$function$;

GRANT EXECUTE ON FUNCTION public.is_email_domain_blocked(text) TO anon, authenticated;
