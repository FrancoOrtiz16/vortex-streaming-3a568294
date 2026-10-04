-- Ranking de resellers visible para los propios resellers.
--
-- Hasta ahora el ranking (panel admin → Ranking de Resellers) se calculaba
-- en el navegador leyendo user_roles, profiles y subscriptions de TODOS los
-- resellers — algo que solo el admin puede hacer por RLS. Esta función hace
-- el mismo cálculo en la base y la usan tanto el panel admin como el panel
-- de reseller (src/hooks/useResellerRanking.ts), así hay una sola fuente
-- para "quién va primero".
--
-- Qué cuenta como venta (misma regla que tenía el hook del admin):
-- suscripciones nuevas (created_at dentro del rango) con status
-- 'active'/'confirmed', que no son prueba gratuita (is_trial), cuyo user_id
-- es un reseller. Un combo es una sola fila, así que suma 1 venta.
-- Orden: más ventas primero; a igual ventas, más facturado.
--
-- El rango de fechas lo manda el frontend (mes en hora de Venezuela y el
-- día de arranque especial de septiembre 2026, ver
-- RANKING_START_DAY_OVERRIDE) para no duplicar esa lógica acá. Pisos y
-- premios en USDT también se calculan en el frontend.
--
-- Privacidad: un reseller ve solo nombre (display_name, nunca el email),
-- posición y cantidad de ventas — de nadie, ni de sí mismo, recibe lo
-- facturado (revenue llega NULL). El user_id solo lo recibe de su propia
-- fila. El admin ve todo. Al reseller siempre se le devuelve su propia
-- fila aunque esté fuera del top.
--
-- No se aplica solo: hay que pegarlo a mano en el SQL Editor de Supabase.

CREATE OR REPLACE FUNCTION public.get_reseller_ranking(
  p_start timestamptz,
  p_end timestamptz,
  p_limit integer DEFAULT 10
)
RETURNS TABLE(
  rank_position integer,
  user_id uuid,
  display_name text,
  sales_count integer,
  revenue numeric,
  is_me boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  _uid uuid := auth.uid();
  _is_admin boolean;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  _is_admin := public.has_role(_uid, 'admin');
  IF NOT _is_admin AND NOT public.has_role(_uid, 'reseller') THEN
    RAISE EXCEPTION 'El ranking solo está disponible para resellers';
  END IF;

  IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start OR p_end - p_start > interval '32 days' THEN
    RAISE EXCEPTION 'Rango de fechas inválido';
  END IF;

  RETURN QUERY
  WITH resellers AS (
    SELECT DISTINCT ur.user_id
    FROM public.user_roles ur
    WHERE ur.role = 'reseller'
  ),
  stats AS (
    SELECT s.user_id,
           count(*)::integer AS sales_count,
           sum(COALESCE(s.reseller_sale_price, s.custom_price, 0))::numeric AS revenue
    FROM public.subscriptions s
    JOIN resellers r ON r.user_id = s.user_id
    WHERE COALESCE(s.is_trial, false) = false
      AND s.status IN ('active', 'confirmed')
      AND s.created_at >= p_start
      AND s.created_at < p_end
    GROUP BY s.user_id
  ),
  ranked AS (
    SELECT st.user_id,
           st.sales_count,
           st.revenue,
           row_number() OVER (ORDER BY st.sales_count DESC, st.revenue DESC, st.user_id)::integer AS pos
    FROM stats st
  )
  SELECT rk.pos,
         CASE WHEN _is_admin OR rk.user_id = _uid THEN rk.user_id END,
         COALESCE(
           NULLIF(btrim(p.display_name), ''),
           CASE WHEN _is_admin THEN p.email END,
           'Reseller ' || upper(left(rk.user_id::text, 4))
         ),
         rk.sales_count,
         CASE WHEN _is_admin THEN rk.revenue END,
         rk.user_id = _uid
  FROM ranked rk
  LEFT JOIN public.profiles p ON p.user_id = rk.user_id
  WHERE rk.pos <= GREATEST(1, LEAST(COALESCE(p_limit, 10), 50))
     OR rk.user_id = _uid
  ORDER BY rk.pos;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_reseller_ranking(timestamptz, timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_reseller_ranking(timestamptz, timestamptz, integer) TO authenticated, service_role;
