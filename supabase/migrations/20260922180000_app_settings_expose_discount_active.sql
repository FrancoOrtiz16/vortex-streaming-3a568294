-- Las políticas RLS de SELECT sobre app_settings (no versionadas hasta
-- ahora, creadas a mano desde el SQL Editor) tienen una whitelist de claves
-- públicas que NUNCA incluyó 'discount_active' — solo 'discount_enabled',
-- 'discount_min_items' y 'discount_percentage'. Confirmado corriendo:
--   select policyname, cmd, roles, qual from pg_policies where tablename = 'app_settings';
-- en el SQL Editor (2026-09-22).
--
-- Efecto real: un cliente normal (anon o authenticated no-admin) nunca pudo
-- leer 'discount_active'. cartStore.ts (loadDiscountSettings) cae entonces
-- a su default hardcodeado `active: true` SIEMPRE, sin importar lo que el
-- admin configure en el panel de Ajustes — el toggle "Descuento activo"
-- nunca tuvo efecto visible para el cliente. Como el trigger
-- validate_order_total sí lee esta clave sin RLS (corre SECURITY DEFINER),
-- ve el valor real (ej. false) mientras el carrito sigue mostrando/cobrando
-- con el 10% de descuento fantasma — eso puede terminar rechazando pedidos
-- válidos con "El total del pedido no coincide con los precios del
-- catálogo" en cuanto el admin apague el descuento, mismo síntoma del
-- incidente de códigos promocionales ya documentado, en sentido inverso.
--
-- Fix: agregar 'discount_active' a la whitelist de ambas políticas de
-- lectura pública, igual que ya están las otras 3 claves de descuento.
ALTER POLICY "Anon can view public settings" ON public.app_settings
  USING (
    key = ANY (ARRAY[
      'usd_ves_rate'::text,
      'admin_whatsapp'::text,
      'discount_active'::text,
      'discount_min_items'::text,
      'discount_percentage'::text,
      'discount_enabled'::text,
      'terms_and_conditions'::text,
      'push_notification'::text
    ])
  );

ALTER POLICY "Authenticated can view public or admin settings" ON public.app_settings
  USING (
    (key = ANY (ARRAY[
      'usd_ves_rate'::text,
      'admin_whatsapp'::text,
      'discount_active'::text,
      'discount_min_items'::text,
      'discount_percentage'::text,
      'discount_enabled'::text,
      'terms_and_conditions'::text,
      'push_notification'::text
    ]))
    OR has_role(auth.uid(), 'admin'::app_role)
  );
