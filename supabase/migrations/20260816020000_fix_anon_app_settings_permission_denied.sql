-- La política "Public can view public settings" (20260810000000) evalúa
-- `has_role(auth.uid(), 'admin')` dentro de su USING, y aplica también al
-- rol anon. Pero una migración anterior (20260502165715) revocó EXECUTE
-- sobre public.has_role() para anon/PUBLIC como endurecimiento de
-- seguridad, dejándolo solo para authenticated. Postgres necesita permiso
-- de EJECUCIÓN para evaluar la función dentro de la política, sin importar
-- si el resultado sería false, así que cualquier lectura anónima de
-- app_settings falla con 401 "permission denied for function has_role"
-- en vez de simplemente filtrar filas. Resultado: un visitante no logueado
-- nunca puede leer terms_and_conditions, usd_ves_rate, etc.
--
-- Se separa la política en dos: anon solo compara `key IN (...)` (sin
-- invocar has_role), y authenticated conserva el OR con has_role para que
-- los admins sigan viendo la tabla completa. Así no hace falta reabrir el
-- EXECUTE de has_role a anon.
DROP POLICY IF EXISTS "Public can view public settings" ON public.app_settings;

CREATE POLICY "Anon can view public settings"
ON public.app_settings
FOR SELECT
TO anon
USING (
  key IN (
    'usd_ves_rate',
    'admin_whatsapp',
    'discount_min_items',
    'discount_percentage',
    'terms_and_conditions',
    'push_notification'
  )
);

CREATE POLICY "Authenticated can view public or admin settings"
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
  OR public.has_role(auth.uid(), 'admin'::app_role)
);
