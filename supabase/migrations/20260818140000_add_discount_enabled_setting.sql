-- Permite activar/desactivar el descuento por cantidad del carrito desde el
-- panel admin (nueva clave `discount_enabled` en app_settings). Se agrega a
-- la misma whitelist que ya usan `discount_min_items`/`discount_percentage`
-- para que el carrito (visitante anónimo o cliente logueado) pueda leerla.
DROP POLICY IF EXISTS "Anon can view public settings" ON public.app_settings;
DROP POLICY IF EXISTS "Authenticated can view public or admin settings" ON public.app_settings;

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
    'discount_enabled',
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
    'discount_enabled',
    'terms_and_conditions',
    'push_notification'
  )
  OR public.has_role(auth.uid(), 'admin'::app_role)
);

-- Valor por defecto: descuento activado, para no cambiar el comportamiento
-- actual del carrito en instalaciones existentes que no tengan esta key aún.
INSERT INTO public.app_settings (key, value)
VALUES ('discount_enabled', 'true')
ON CONFLICT (key) DO NOTHING;

NOTIFY pgrst, 'reload schema';
