-- Interruptor manual "en stock / agotado" por producto (Admin → Stock →
-- Productos de la tienda).
--
-- services.manual_out_of_stock = true: el producto sigue visible en la
-- tienda pero sale "Agotado" y no se puede comprar, sin importar el cupo
-- calculado de las cuentas de proveedor (también le gana a "Forzar
-- disponible"). Un combo que incluye un servicio apagado también queda
-- agotado. Las renovaciones de suscripciones existentes NO se bloquean:
-- agotado es para ventas nuevas.
--
-- 1. Columna nueva (default false: nada cambia hasta que el admin apague
--    un producto).
-- 2. block_manual_out_of_stock_purchase(): trigger BEFORE INSERT en
--    subscriptions (una compra nueva = un INSERT; la renovación es un
--    UPDATE y no pasa por acá). Rechaza la compra si el servicio, o algún
--    servicio incluido en el combo, está apagado. Es el respaldo del
--    servidor: la tienda ya no deja agregarlo al carrito, pero un carrito
--    armado antes de apagarlo podría llegar al checkout. Los admins quedan
--    exentos (suscripciones manuales desde el panel). Es un trigger aparte:
--    no toca enforce_subscription_price_on_insert ni las políticas RLS.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS manual_out_of_stock boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.services.manual_out_of_stock IS
  'Apagado a mano en Admin → Stock: el producto se ve "Agotado" y no se puede comprar (compras nuevas), sin importar el cupo de las cuentas de proveedor.';

CREATE OR REPLACE FUNCTION public.block_manual_out_of_stock_purchase()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _blocked text;
BEGIN
  IF NEW.service_id IS NULL OR auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  SELECT s.name INTO _blocked
  FROM public.services s
  WHERE s.manual_out_of_stock
    AND (
      s.id = NEW.service_id
      OR s.id IN (
        SELECT ci.included_service_id FROM public.combo_items ci
        WHERE ci.combo_service_id = NEW.service_id
      )
    )
  LIMIT 1;

  IF _blocked IS NOT NULL THEN
    RAISE EXCEPTION '% está agotado en este momento', _blocked;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS block_manual_out_of_stock_purchase_trg ON public.subscriptions;
CREATE TRIGGER block_manual_out_of_stock_purchase_trg
  BEFORE INSERT ON public.subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.block_manual_out_of_stock_purchase();

REVOKE EXECUTE ON FUNCTION public.block_manual_out_of_stock_purchase() FROM anon, authenticated, PUBLIC;

NOTIFY pgrst, 'reload schema';
