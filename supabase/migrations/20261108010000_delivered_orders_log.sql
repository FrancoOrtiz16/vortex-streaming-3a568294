-- "Pedidos entregados" del hero: contador que NUNCA baja.
--
-- 20261108000000 contaba las suscripciones y recargas que existen HOY.
-- Ese número bajaba si se borraba una suscripción o un usuario (Admin →
-- Usuarios → eliminar borra sus subscriptions, gaming_topup_orders y
-- payment_history), y no contaba las renovaciones.
--
-- Ahora cada entrega se anota UNA vez en delivered_orders_log, sin claves
-- foráneas (borrar la suscripción, la recarga o el usuario no borra la
-- anotación), y get_public_store_stats() cuenta esas filas. Cuenta como
-- pedido entregado:
--   - streaming, compra o renovación: una suscripción que pasa de
--     'pending_approval' a 'active' (approvePayment), sin contar pruebas
--     gratuitas (is_trial);
--   - streaming cargada por el admin directo como activa (suscripción
--     manual, o desde "sincronizar órdenes"), sin pruebas gratuitas;
--   - gaming: un pedido de recarga/gift card que pasa a 'delivered'
--     (una sola vez por pedido).
-- Una suscripción que vence o no se renueva no resta nada.
--
-- Respaldo inicial (solo si el registro está vacío): una fila por cada
-- suscripción que ya se entregó (misma regla que 20261108000000), una por
-- cada renovación aprobada en payment_history y una por cada recarga
-- entregada. Lo que ya se borró antes de correr esto no se puede recuperar.
--
-- Agrega triggers AFTER (no cambian los datos de la fila) en subscriptions
-- y gaming_topup_orders; no toca los triggers de precio ni las políticas
-- RLS existentes. La tabla nueva tiene RLS sin políticas: solo la leen y
-- escriben las funciones de abajo.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

CREATE TABLE IF NOT EXISTS public.delivered_orders_log (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('streaming', 'streaming_renewal', 'gaming')),
  -- id de la suscripción o del pedido gaming, solo como referencia (sin FK).
  ref_id uuid,
  delivered_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.delivered_orders_log IS
  'Una fila por pedido entregado (streaming, renovación o gaming). Sin FKs y nunca se borra: alimenta "pedidos entregados" del hero (get_public_store_stats).';

-- Un pedido gaming se entrega una sola vez.
CREATE UNIQUE INDEX IF NOT EXISTS delivered_orders_log_gaming_once
  ON public.delivered_orders_log (ref_id) WHERE kind = 'gaming';

ALTER TABLE public.delivered_orders_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivered_orders_log FROM anon, authenticated;

-- Respaldo inicial.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.delivered_orders_log) THEN
    INSERT INTO public.delivered_orders_log (kind, ref_id, delivered_at)
    SELECT 'streaming', s.id, COALESCE(s.created_at, now())
    FROM public.subscriptions s
    WHERE COALESCE(s.is_trial, false) = false
      AND COALESCE(s.status, '') NOT IN ('rejected', 'pending')
      AND NOT (s.status = 'pending_approval' AND s.renewal_requested_at IS NULL);

    INSERT INTO public.delivered_orders_log (kind, ref_id, delivered_at)
    SELECT 'streaming_renewal', ph.subscription_id, COALESCE(ph.created_at, now())
    FROM public.payment_history ph
    WHERE ph.status = 'approved'
      AND COALESCE(ph.is_renewal, false) = true
      AND ph.subscription_id IS NOT NULL;

    INSERT INTO public.delivered_orders_log (kind, ref_id, delivered_at)
    SELECT 'gaming', g.id, COALESCE(g.updated_at, g.created_at, now())
    FROM public.gaming_topup_orders g
    WHERE g.status = 'delivered'
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.log_subscription_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(NEW.is_trial, false) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'active' THEN
      INSERT INTO public.delivered_orders_log (kind, ref_id) VALUES ('streaming', NEW.id);
    END IF;
  ELSIF OLD.status = 'pending_approval' AND NEW.status = 'active' THEN
    -- Renovación si la suscripción ya se había entregado antes
    -- (renewExistingSubscription marca renewal_requested_at, que
    -- approvePayment limpia en el mismo UPDATE; también una prueba
    -- gratuita que se paga y deja de serlo).
    INSERT INTO public.delivered_orders_log (kind, ref_id)
    VALUES (
      CASE WHEN OLD.renewal_requested_at IS NOT NULL OR COALESCE(OLD.is_trial, false) THEN 'streaming_renewal' ELSE 'streaming' END,
      NEW.id
    );
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS log_subscription_delivery_trg ON public.subscriptions;
CREATE TRIGGER log_subscription_delivery_trg
  AFTER INSERT OR UPDATE OF status ON public.subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.log_subscription_delivery();

CREATE OR REPLACE FUNCTION public.log_gaming_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status = 'delivered' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'delivered') THEN
    INSERT INTO public.delivered_orders_log (kind, ref_id)
    VALUES ('gaming', NEW.id)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS log_gaming_delivery_trg ON public.gaming_topup_orders;
CREATE TRIGGER log_gaming_delivery_trg
  AFTER INSERT OR UPDATE OF status ON public.gaming_topup_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.log_gaming_delivery();

REVOKE EXECUTE ON FUNCTION public.log_subscription_delivery() FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.log_gaming_delivery() FROM anon, authenticated, PUBLIC;

-- Igual que 20261108000000 salvo delivered_orders, que ahora sale del registro.
CREATE OR REPLACE FUNCTION public.get_public_store_stats()
RETURNS TABLE (delivered_orders bigint, review_count bigint, average_rating numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    (SELECT count(*) FROM public.delivered_orders_log) AS delivered_orders,
    (SELECT count(*) FROM public.service_reviews r WHERE r.is_approved) AS review_count,
    (SELECT round(avg(r.rating)::numeric, 1) FROM public.service_reviews r WHERE r.is_approved) AS average_rating;
$function$;

REVOKE ALL ON FUNCTION public.get_public_store_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_store_stats() TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
