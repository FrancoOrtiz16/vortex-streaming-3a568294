-- get_combo_stock() (20260819150000_...sql) ya calcula el mínimo entre los
-- componentes de un combo, pero solo devuelve ese número final — no dice
-- CUÁL servicio incluido es el que está limitando el stock. Sin eso, el
-- admin no tiene forma de saber qué reabastecer.
--
-- get_combo_stock_breakdown() expone una fila por cada (combo, servicio
-- incluido) con el stock de ESE componente, para que la UI pueda armar el
-- detalle completo y resaltar el cuello de botella. Reutiliza el mismo
-- matching por nombre que get_combo_stock()/get_public_stock() — no cambia
-- la lógica de cálculo, solo la desagrega.
CREATE OR REPLACE FUNCTION public.get_combo_stock_breakdown()
RETURNS TABLE(
  combo_service_id uuid,
  combo_name text,
  included_service_id uuid,
  included_service_name text,
  profiles_available bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
  WITH stock AS (
    SELECT service_name, profiles_available FROM public.get_public_stock()
  ),
  combo_components AS (
    SELECT
      combo.id AS combo_service_id,
      combo.name AS combo_name,
      included.id AS included_service_id,
      coalesce(included.group_name, included.name) AS included_service_name,
      lower(coalesce(included.group_name, included.name)) AS included_name_normalized
    FROM public.services combo
    JOIN public.combo_items ci ON ci.combo_service_id = combo.id
    JOIN public.services included ON included.id = ci.included_service_id
    WHERE combo.category = 'Combos'
      AND public.has_role(auth.uid(), 'admin')
  ),
  component_matches AS (
    SELECT
      cc.combo_service_id,
      cc.included_service_id,
      s.profiles_available
    FROM combo_components cc
    JOIN stock s
      ON cc.included_name_normalized LIKE '%' || lower(s.service_name) || '%'
      OR lower(s.service_name) LIKE '%' || cc.included_name_normalized || '%'
  )
  SELECT
    cc.combo_service_id,
    cc.combo_name,
    cc.included_service_id,
    cc.included_service_name,
    CASE WHEN bool_or(cm.included_service_id IS NOT NULL)
      THEN sum(cm.profiles_available)
      ELSE NULL
    END AS profiles_available
  FROM combo_components cc
  LEFT JOIN component_matches cm
    ON cm.combo_service_id = cc.combo_service_id
   AND cm.included_service_id = cc.included_service_id
  GROUP BY cc.combo_service_id, cc.combo_name, cc.included_service_id, cc.included_service_name;
$$;

REVOKE ALL ON FUNCTION public.get_combo_stock_breakdown() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_combo_stock_breakdown() TO authenticated, service_role;
