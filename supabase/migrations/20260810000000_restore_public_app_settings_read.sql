-- Una limpieza de seguridad anterior (20260802010242) restringió la lectura
-- de app_settings para usuarios AUTENTICADOS a un listado de claves públicas,
-- pero en algún punto posterior la política original "Anyone can view
-- settings" (rol anon/público, sin restricción) quedó eliminada sin
-- reemplazo para visitantes NO logueados. Resultado: un visitante anónimo
-- no puede leer ninguna fila de app_settings, así que la tasa de cambio cae
-- silenciosamente al fallback hardcodeado del frontend y la pantalla de
-- registro siempre muestra "Términos y condiciones no disponibles aún"
-- porque terms_and_conditions tampoco resuelve.
--
-- Se restaura el acceso público solo para las claves pensadas para
-- mostrarse fuera de sesión (mismo listado ya usado por la política de
-- autenticados), en vez de volver a exponer la tabla completa.
DROP POLICY IF EXISTS "Anyone can view settings" ON public.app_settings;
DROP POLICY IF EXISTS "Authenticated users can view public settings" ON public.app_settings;

CREATE POLICY "Public can view public settings"
ON public.app_settings
FOR SELECT
TO anon, authenticated
USING (
  key IN (
    'usd_ves_rate',
    'admin_whatsapp',
    'discount_min_items',
    'discount_percentage',
    'terms_and_conditions',
    'push_notification'
  )
  OR public.has_role(auth.uid(), 'admin'::app_role)
);
