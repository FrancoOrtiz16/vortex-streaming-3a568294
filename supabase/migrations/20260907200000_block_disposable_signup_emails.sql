-- Bloquea registros con emails de dominios temporales/desechables o de
-- prueba (ej. "grader_1788798093736@example.com"). El formulario de
-- registro (src/pages/AuthPage.tsx) valida esto client-side para dar
-- feedback inmediato, pero eso es evitable llamando a la API de Supabase
-- directamente — la única barrera real es esta acá, un trigger sobre
-- auth.users que corre sin importar el camino de creación (signUp con
-- password, OAuth de Google, o el API admin), así que la revisamos acá.
--
-- Tabla en vez de lista fija en el código: para sumar/sacar dominios sin
-- necesitar una migración nueva cada vez que aparece un proveedor de
-- correos temporales distinto.

CREATE TABLE IF NOT EXISTS public.blocked_email_domains (
  domain text PRIMARY KEY,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.blocked_email_domains ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage blocked email domains" ON public.blocked_email_domains;
CREATE POLICY "Admins can manage blocked email domains"
  ON public.blocked_email_domains
  FOR ALL
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.blocked_email_domains (domain, reason) VALUES
  -- Dominios reservados de documentación/pruebas (RFC 2606) — nunca son
  -- bandejas reales, es el caso que disparó este cambio.
  ('example.com', 'Dominio reservado de documentación (RFC 2606), no es un correo real'),
  ('example.net', 'Dominio reservado de documentación (RFC 2606), no es un correo real'),
  ('example.org', 'Dominio reservado de documentación (RFC 2606), no es un correo real'),
  ('example.edu', 'Dominio reservado de documentación (RFC 2606), no es un correo real'),
  ('test.com', 'Dominio usado habitualmente en datos de prueba'),
  ('test.org', 'Dominio usado habitualmente en datos de prueba'),
  -- Proveedores de correo temporal/desechable conocidos.
  ('mailinator.com', 'Correo temporal desechable'),
  ('guerrillamail.com', 'Correo temporal desechable'),
  ('guerrillamail.info', 'Correo temporal desechable'),
  ('guerrillamail.biz', 'Correo temporal desechable'),
  ('guerrillamail.de', 'Correo temporal desechable'),
  ('guerrillamailblock.com', 'Correo temporal desechable'),
  ('sharklasers.com', 'Correo temporal desechable'),
  ('grr.la', 'Correo temporal desechable'),
  ('10minutemail.com', 'Correo temporal desechable'),
  ('10minutemail.net', 'Correo temporal desechable'),
  ('20minutemail.com', 'Correo temporal desechable'),
  ('tempmail.com', 'Correo temporal desechable'),
  ('temp-mail.org', 'Correo temporal desechable'),
  ('temp-mail.io', 'Correo temporal desechable'),
  ('tempmailo.com', 'Correo temporal desechable'),
  ('tempinbox.com', 'Correo temporal desechable'),
  ('throwawaymail.com', 'Correo temporal desechable'),
  ('dispostable.com', 'Correo temporal desechable'),
  ('fakeinbox.com', 'Correo temporal desechable'),
  ('fakemailgenerator.com', 'Correo temporal desechable'),
  ('getnada.com', 'Correo temporal desechable'),
  ('getairmail.com', 'Correo temporal desechable'),
  ('mailnesia.com', 'Correo temporal desechable'),
  ('mailcatch.com', 'Correo temporal desechable'),
  ('maildrop.cc', 'Correo temporal desechable'),
  ('mintemail.com', 'Correo temporal desechable'),
  ('mohmal.com', 'Correo temporal desechable'),
  ('moakt.com', 'Correo temporal desechable'),
  ('moakt.cc', 'Correo temporal desechable'),
  ('yopmail.com', 'Correo temporal desechable'),
  ('yopmail.net', 'Correo temporal desechable'),
  ('yopmail.fr', 'Correo temporal desechable'),
  ('trashmail.com', 'Correo temporal desechable'),
  ('trashmail.net', 'Correo temporal desechable'),
  ('discard.email', 'Correo temporal desechable'),
  ('discardmail.com', 'Correo temporal desechable'),
  ('spam4.me', 'Correo temporal desechable'),
  ('mytemp.email', 'Correo temporal desechable'),
  ('emailondeck.com', 'Correo temporal desechable'),
  ('mailtemp.info', 'Correo temporal desechable'),
  ('tempail.com', 'Correo temporal desechable'),
  ('burnermail.io', 'Correo temporal desechable'),
  ('tmpmail.org', 'Correo temporal desechable'),
  ('tmpmail.net', 'Correo temporal desechable'),
  ('tmpeml.com', 'Correo temporal desechable'),
  ('mailsac.com', 'Correo temporal desechable'),
  ('mailnull.com', 'Correo temporal desechable'),
  ('nwytg.com', 'Correo temporal desechable'),
  ('inboxbear.com', 'Correo temporal desechable')
ON CONFLICT (domain) DO NOTHING;

CREATE OR REPLACE FUNCTION public.validate_signup_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _domain text;
BEGIN
  IF NEW.email IS NULL THEN
    RETURN NEW;
  END IF;

  _domain := lower(split_part(NEW.email, '@', 2));

  IF _domain = '' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.blocked_email_domains WHERE domain = _domain) THEN
    RAISE EXCEPTION 'No se permiten correos temporales o de prueba (%). Usa un correo real para registrarte.', _domain
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_validate_signup_email ON auth.users;

CREATE TRIGGER trg_validate_signup_email
  BEFORE INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_signup_email();
