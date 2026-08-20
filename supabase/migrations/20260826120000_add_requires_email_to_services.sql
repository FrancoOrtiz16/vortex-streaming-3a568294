-- Reemplaza el enfoque anterior (adivinar por account_type/nombre del
-- producto en el frontend, ej. "Perfil Extra" o "Canva") por un control
-- explícito del admin: un toggle por producto en Inventario. Cuando está
-- activo, el checkout le pide al cliente el correo antes de agregar el
-- producto al carrito (se guarda en subscriptions.requested_email).
ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS requires_email boolean NOT NULL DEFAULT false;
