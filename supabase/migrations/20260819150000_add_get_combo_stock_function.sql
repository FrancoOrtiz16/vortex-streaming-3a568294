-- Los combos (services.category = 'Combos') no tenían ningún chequeo de stock:
-- CombosSection solo miraba los flags booleanos is_available/is_upcoming, así
-- que un combo se mostraba "disponible" aunque alguno de sus servicios
-- incluidos (combo_items) estuviera agotado en provider_accounts.
--
-- get_combo_stock() reutiliza get_public_stock() (ya expone profiles_available
-- por service_name, público) y lo cruza contra combo_items para cada combo,
-- usando el mismo matching por nombre (case-insensitive, substring) que ya usa
-- el frontend en ProductCard/CombosSection. El stock del combo es el MÍNIMO
-- entre sus componentes: un combo está agotado si cualquiera de los servicios
-- que lo componen lo está.
--
-- Un servicio incluido que no matchea contra ningún registro de stock (p.ej.
-- una variante "Cuenta Completa" que no depende de cupo de perfiles) no cuenta
-- como agotado: se excluye del mínimo en vez de forzarlo a 0.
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
  component_matches AS (
    SELECT
      cc.combo_service_id,
      cc.included_service_id,
      s.profiles_available
    FROM combo_components cc
    JOIN stock s
      ON cc.included_name LIKE '%' || lower(s.service_name) || '%'
      OR lower(s.service_name) LIKE '%' || cc.included_name || '%'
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
