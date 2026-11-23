-- Términos y condiciones propios de cada servicio.
--
-- Cada servicio (Netflix perfil, Netflix cuenta completa, Canva, Spotify...)
-- tiene condiciones distintas. Se editan en Admin → Inventario y se usan:
--   * en el mensaje de credenciales del admin (EditSubscriptionModal) y en el
--     token {{terminos}} de la plantilla de los resellers;
--   * en la web: antes de pagar (checkout), en las credenciales del panel del
--     cliente y en la página de Términos.
-- Si un servicio no tiene texto, se usa el de antes (src/lib/serviceTerms.ts).
--
-- Solo agrega una columna de texto; los triggers de precio/stock y las
-- políticas RLS de services no cambian (la columna se lee como el resto).
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

ALTER TABLE public.services ADD COLUMN IF NOT EXISTS terms text;

COMMENT ON COLUMN public.services.terms IS
  'Términos y condiciones propios del servicio (mensaje de credenciales y web). NULL = texto por defecto.';
