-- ⚠️ MIGRACIÓN PARA REVISAR ANTES DE APLICAR EN PRODUCCIÓN ⚠️
--
-- Contexto: get_combo_stock() empareja cada servicio incluido en un combo
-- contra el stock público (get_public_stock(), agrupado por service_name)
-- usando SOLO comparación difusa bidireccional por substring:
--   included_name LIKE '%' || service_name || '%'
--   OR service_name LIKE '%' || included_name || '%'
-- Esto es lo que el propio autor de 20260819150000_add_get_combo_stock_function.sql
-- documentó como matching "por nombre", y quedó fuera del alcance de la
-- migración de Nivel 2 (20260827120000_add_provider_account_id_level2.sql)
-- porque provider_accounts no tiene un service_id (FK real a services) —
-- solo un service_name de texto libre — así que no existe hoy un join
-- estructural posible sin antes agregar y poblar esa columna con datos
-- reales de producción, algo que no se puede hacer a ciegas desde el
-- historial de migraciones.
--
-- Este cambio es el más seguro que se puede hacer SIN esos datos: si un
-- servicio incluido tiene un match EXACTO (mismo nombre, sin distinguir
-- mayúsculas/espacios) contra una fila de stock, se usa solo ese match
-- exacto en vez de sumarlo junto con cualquier otro match difuso por
-- substring. El fallback difuso (idéntico al actual) se mantiene tal cual
-- para los servicios que no tengan ningún match exacto, así que no cambia
-- nada para esos casos.
--
-- ⚠️ RIESGO A REVISAR: si hoy el matching difuso está sumando a propósito
-- el stock de varias cuentas con nombres relacionados (p.ej. un combo que
-- espera que "Netflix" cuente tanto la cuenta "Netflix" como "Netflix 4K")
-- para el servicio que SÍ tiene un match exacto, este cambio dejaría de
-- sumar esas otras cuentas y el stock mostrado bajaría. Antes de aplicar
-- esto en producción: correr `SELECT * FROM get_combo_stock()` antes y
-- después (en una réplica o ventana de bajo tráfico) y comparar que los
-- números que cambian tengan sentido para el catálogo real.

CREATE OR REPLACE FUNCTION public.get_combo_stock()
RETURNS TABLE(
  combo_service_id uuid,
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
      included.id AS included_service_id,
      lower(coalesce(included.group_name, included.name)) AS included_name
    FROM public.services combo
    JOIN public.combo_items ci ON ci.combo_service_id = combo.id
    JOIN public.services included ON included.id = ci.included_service_id
    WHERE combo.category = 'Combos'
  ),
  exact_matches AS (
    SELECT
      cc.combo_service_id,
      cc.included_service_id,
      s.profiles_available
    FROM combo_components cc
    JOIN stock s ON lower(btrim(s.service_name)) = cc.included_name
  ),
  fuzzy_matches AS (
    SELECT
      cc.combo_service_id,
      cc.included_service_id,
      s.profiles_available
    FROM combo_components cc
    JOIN stock s
      ON cc.included_name LIKE '%' || lower(s.service_name) || '%'
      OR lower(s.service_name) LIKE '%' || cc.included_name || '%'
    WHERE NOT EXISTS (
      SELECT 1 FROM exact_matches em
      WHERE em.combo_service_id = cc.combo_service_id
        AND em.included_service_id = cc.included_service_id
    )
  ),
  component_matches AS (
    SELECT * FROM exact_matches
    UNION ALL
    SELECT * FROM fuzzy_matches
  ),
  component_totals AS (
    SELECT
      cc.combo_service_id,
      cc.included_service_id,
      CASE WHEN bool_or(cm.included_service_id IS NOT NULL)
        THEN sum(cm.profiles_available)
        ELSE NULL
      END AS profiles_available
    FROM combo_components cc
    LEFT JOIN component_matches cm
      ON cm.combo_service_id = cc.combo_service_id
     AND cm.included_service_id = cc.included_service_id
    GROUP BY cc.combo_service_id, cc.included_service_id
  )
  SELECT
    combo_service_id,
    min(profiles_available) AS profiles_available
  FROM component_totals
  GROUP BY combo_service_id;
$$;

REVOKE ALL ON FUNCTION public.get_combo_stock() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_combo_stock() TO anon, authenticated, service_role;
