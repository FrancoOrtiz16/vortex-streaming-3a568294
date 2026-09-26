-- Ranking público de "lo que más se está vendiendo" para el cuadro
-- "Destacados de hoy" de la home (HeroSection). Hasta ahora ese cuadro
-- mostraba simplemente los 3 primeros servicios por sort_order.
--
-- Por qué una función nueva y no get_top_selling_services(): esa función
-- existe en producción pero no está versionada en el repo (su definición
-- real se desconoce) y devuelve total_usd — lo facturado por producto —,
-- que no corresponde exponer a cualquier visitante anónimo. Esta devuelve
-- SOLO el service_id y su posición, sin cantidades ni montos.
--
-- Qué cuenta como venta: la misma regla que el panel admin de Ventas
-- (useSalesData.ts) — suscripciones con status 'active'/'confirmed' que no
-- son de prueba (is_trial = false). Cada suscripción suma una vez, en la
-- fecha más reciente entre su alta y su última renovación, así una
-- renovación dentro de la ventana también cuenta como venta. Solo entran
-- servicios publicados (is_available y no is_upcoming), los mismos que ve
-- el catálogo público.
--
-- No versionada como migración automática: correr este bloque a mano en el
-- SQL Editor de Supabase (ver MIGRATIONS_HISTORY.md). Mientras no se corra,
-- el cuadro sigue mostrando el orden del catálogo (el frontend tiene
-- fallback).

CREATE OR REPLACE FUNCTION public.get_public_top_sellers(days_window integer DEFAULT 7, limit_count integer DEFAULT 3)
RETURNS TABLE(service_id uuid, rank integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT ranked.service_id, ranked.rank
  FROM (
    SELECT
      s.service_id,
      row_number() OVER (ORDER BY count(*) DESC, min(sv.sort_order) ASC)::integer AS rank
    FROM public.subscriptions s
    JOIN public.services sv ON sv.id = s.service_id
    WHERE s.status IN ('active', 'confirmed')
      AND COALESCE(s.is_trial, false) = false
      AND sv.is_available = true
      AND COALESCE(sv.is_upcoming, false) = false
      AND GREATEST(s.created_at, COALESCE(s.last_renewal::timestamptz, s.created_at))
          >= now() - make_interval(days => GREATEST(1, LEAST(COALESCE(days_window, 7), 90)))
    GROUP BY s.service_id
  ) ranked
  WHERE ranked.rank <= GREATEST(1, LEAST(COALESCE(limit_count, 3), 20))
  ORDER BY ranked.rank;
$function$;

REVOKE ALL ON FUNCTION public.get_public_top_sellers(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_top_sellers(integer, integer) TO anon, authenticated, service_role;
