-- Cuándo cambiaron por última vez las credenciales de cada servicio de un
-- combo.
--
-- El aviso de "Cambio de credenciales" del panel admin
-- (EditSubscriptionModal.tsx) listaba TODOS los servicios del combo aunque
-- solo hubiera cambiado uno. credential_changes no sirve para esto: registra
-- cambios de la suscripción, no de cada ítem del combo. Con esta columna,
-- al guardar se marca con el mismo timestamp cada servicio que cambió, y el
-- aviso incluye solo los del último guardado.
--
-- La escribe el frontend (el admin ya tiene UPDATE sobre
-- combo_subscription_items por RLS); ningún trigger existente la valida.
-- Si no se corre esta migración, el panel sigue funcionando y el aviso
-- cae al comportamiento anterior (todos los servicios).
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

ALTER TABLE public.combo_subscription_items
  ADD COLUMN IF NOT EXISTS credentials_changed_at timestamptz;

COMMENT ON COLUMN public.combo_subscription_items.credentials_changed_at IS
  'Último guardado del admin que cambió correo/contraseña/perfil/PIN de este servicio del combo. Lo usa el aviso de cambio de credenciales para incluir solo los servicios que cambiaron.';

NOTIFY pgrst, 'reload schema';
