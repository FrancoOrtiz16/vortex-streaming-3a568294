-- Estado independiente por servicio dentro de un combo.
--
-- Hoy un combo (ej. "Netflix P.E + Prime Video") es UNA fila en
-- subscriptions con UN solo status compartido por todos los servicios
-- incluidos (uno por fila en combo_subscription_items, cada uno con su
-- propia credential_email). Si el admin marca el combo como
-- "esperando_reposicion" para reponer el correo de un solo servicio, hoy
-- TODO el combo pasa a ese estado, afectando también al otro servicio que
-- seguía funcionando bien.
--
-- Esta migración agrega un status propio por ítem. subscriptions.status
-- (el padre) sigue siendo el estado de facturación de todo el combo
-- (gobierna next_renewal y qué pasa al cancelar el combo completo); el
-- status de cada ítem es su estado operativo puntual, independiente de los
-- demás ítems del mismo combo.
--
-- Backfill: cada ítem arranca con el status que ya tenía su combo padre,
-- para que nada cambie de comportamiento hasta que un admin edite un ítem
-- puntual.

ALTER TABLE public.combo_subscription_items
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

UPDATE public.combo_subscription_items ci
SET status = s.status
FROM public.subscriptions s
WHERE s.id = ci.subscription_id;
