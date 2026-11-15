-- Modo mantenimiento = "solo renovaciones".
--
-- Antes el mantenimiento cerraba toda la web para los clientes. Ahora la web
-- sigue abierta para que puedan RENOVAR, pero no se aceptan compras nuevas.
-- El frontend ya no deja agregarlas al carrito ni pagarlas (cartStore.ts,
-- submitOrder.ts); este trigger es el respaldo del servidor, para que nadie
-- pueda saltarse la web.
--
-- Qué es una compra nueva y qué no:
--   * Compra nueva de streaming/combos = INSERT en public.subscriptions.
--   * Recarga/gift card gaming = INSERT en public.gaming_topup_orders.
--   * Renovación = UPDATE de la suscripción existente (renewExistingSubscription)
--     + su fila en payment_history y el pedido en orders: NO se tocan, por eso
--     orders y payment_history no se bloquean aquí.
-- Quedan exentos los administradores (altas manuales desde el panel) y el
-- servidor sin sesión de usuario (auth.uid() NULL: funciones, cron).
--
-- No reemplaza ningún trigger existente (enforce_subscription_price_on_insert,
-- block_manual_out_of_stock_purchase, etc.): es un trigger aparte.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

CREATE OR REPLACE FUNCTION public.block_new_purchases_in_maintenance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF coalesce((
    SELECT lower(btrim(value)) = 'true' FROM public.app_settings WHERE key = 'maintenance_mode'
  ), false) THEN
    RAISE EXCEPTION 'Estamos en mantenimiento: por ahora solo se pueden renovar servicios. Las compras nuevas vuelven pronto.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS block_new_purchases_in_maintenance ON public.subscriptions;
CREATE TRIGGER block_new_purchases_in_maintenance
  BEFORE INSERT ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.block_new_purchases_in_maintenance();

DROP TRIGGER IF EXISTS block_new_purchases_in_maintenance ON public.gaming_topup_orders;
CREATE TRIGGER block_new_purchases_in_maintenance
  BEFORE INSERT ON public.gaming_topup_orders
  FOR EACH ROW EXECUTE FUNCTION public.block_new_purchases_in_maintenance();
