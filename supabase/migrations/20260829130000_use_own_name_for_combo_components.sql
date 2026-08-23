-- get_combo_stock() y get_combo_stock_breakdown() identificaban cada
-- componente de un combo con coalesce(included.group_name, included.name)
-- en vez de con included.name. group_name existe para agrupar variantes de
-- un mismo servicio en el catálogo público (ver ProductGrid.tsx/
-- ProductCard.tsx) — es una etiqueta de presentación, no un identificador de
-- stock. Cuando un producto único (con su propio id y su propio stock en
-- provider_accounts) tiene un group_name que coincide con el de otro
-- servicio distinto (ej. "Perfil Extra" agrupado como "Netflix" en el
-- catálogo), el combo terminaba mostrando y matcheando el stock de ESE OTRO
-- servicio en vez del suyo — combo_items ya guarda el included_service_id
-- exacto, así que no hay ninguna razón para no usar el nombre propio del
-- servicio incluido.
--
-- Este cambio no toca group_name ni el catálogo público: solo deja de usar
-- esa columna para identificar/matchear componentes de combos.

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
      lower(included.name) AS included_name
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
      included.name AS included_service_name,
      lower(included.name) AS included_name_normalized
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
