-- Números reales para el hero de la tienda (HeroSection.tsx), que hasta
-- ahora mostraba "1.240+ pedidos entregados" y "4.9/5 · 86 opiniones
-- verificadas" escritos a mano en el código.
--
-- get_public_store_stats() devuelve solo los totales (nada de datos de
-- clientes), así que la puede llamar cualquier visitante:
--   - delivered_orders: servicios entregados de verdad —
--       * suscripciones que llegaron a activarse: sin pruebas gratuitas
--         (is_trial), sin rechazadas, y sin compras nuevas que todavía
--         esperan aprobación (una renovación pendiente sí cuenta: esa
--         suscripción ya se entregó antes);
--       * + recargas/gift cards gaming entregadas (gaming_topup_orders
--         'delivered').
--   - review_count / average_rating: solo reseñas aprobadas en Admin →
--     Reseñas (service_reviews.is_approved), las mismas que se publican en
--     "Lo que dicen nuestros clientes" (get_public_reviews). average_rating
--     es NULL si todavía no hay ninguna.
--
-- Solo lectura: no toca triggers ni políticas RLS existentes.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

CREATE OR REPLACE FUNCTION public.get_public_store_stats()
RETURNS TABLE (delivered_orders bigint, review_count bigint, average_rating numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    (
      SELECT count(*)
      FROM public.subscriptions s
      WHERE COALESCE(s.is_trial, false) = false
        AND COALESCE(s.status, '') NOT IN ('rejected', 'pending')
        AND NOT (s.status = 'pending_approval' AND s.renewal_requested_at IS NULL)
    ) + (
      SELECT count(*)
      FROM public.gaming_topup_orders g
      WHERE g.status = 'delivered'
    ) AS delivered_orders,
    (SELECT count(*) FROM public.service_reviews r WHERE r.is_approved) AS review_count,
    (SELECT round(avg(r.rating)::numeric, 1) FROM public.service_reviews r WHERE r.is_approved) AS average_rating;
$function$;

REVOKE ALL ON FUNCTION public.get_public_store_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_store_stats() TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
