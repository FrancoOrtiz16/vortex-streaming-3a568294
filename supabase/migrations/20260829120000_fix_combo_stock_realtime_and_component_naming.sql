-- Historial de esta migración — 2026-08-29
--
-- Reporte original: "Stock de Combos" (ComboStockSection.tsx) no reflejaba
-- cambios hechos en la configuración de un combo — agregar/quitar un
-- servicio incluido desde el gestor de combos (ComboServiceManager.tsx, que
-- escribe en combo_items) no se veía en esa pantalla ni con un refresh
-- manual.
--
-- Hipótesis descartada: en un primer momento se sospechó que el stock por
-- servicio individual (provider_accounts) no estaba bien vinculado a los
-- productos de Inventario. Se descartó — ese vínculo ya estaba 100%
-- verificado y funcionando.
--
-- Causa real #1 (UI): ComboStockSection.tsx solo pedía los datos una vez al
-- montar el componente, sin ninguna suscripción a cambios. Se agregó un
-- canal de Supabase Realtime sobre combo_items/provider_accounts/services
-- para que la pantalla se refresque sola.
--
-- Causa real #2 (infraestructura): esa suscripción se conectaba pero nunca
-- recibía ningún evento, porque combo_items y provider_accounts nunca se
-- habían agregado a la publicación de Postgres `supabase_realtime` (solo
-- public.services lo estaba, desde 20260325121913_...sql). Sin esto,
-- Realtime no emite ningún evento para esas tablas sin importar qué
-- suscripción exista del lado del cliente.
--
-- Causa real #3 (la que de verdad explicaba el síntoma reportado): al
-- agregar un servicio nuevo a un combo (ej. "Perfil Extra") y volver a
-- revisar "Stock de Combos", el componente aparecía etiquetado y con el
-- stock de otro servicio (ej. "Netflix") en vez del suyo. get_combo_stock()
-- y get_combo_stock_breakdown() identificaban cada componente de un combo
-- con coalesce(included.group_name, included.name) en vez de con
-- included.name. group_name existe para agrupar variantes de un mismo
-- servicio en el catálogo público (ver ProductGrid.tsx/ProductCard.tsx) —
-- es una etiqueta de presentación, no un identificador de stock. Cuando un
-- producto único (con su propio id y su propio stock en provider_accounts)
-- tiene un group_name que coincide con el de otro servicio distinto (ej.
-- "Perfil Extra" agrupado como "Netflix" en el catálogo, algo intencional
-- y correcto para la tienda pública), el combo terminaba mostrando y
-- matcheando el stock de ese otro servicio — combo_items ya guarda el
-- included_service_id exacto, así que no había ninguna razón para no usar
-- el nombre propio del servicio incluido en vez de su group_name.
--
-- Este archivo reemplaza a los dos que se habían creado por separado
-- durante la investigación (uno para la publicación de realtime, otro para
-- el cambio de group_name → name) — se consolidan en uno solo porque son
-- parte del mismo arreglo. Todo el contenido es idempotente (CREATE OR
-- REPLACE / ALTER PUBLICATION con chequeo de existencia), así que correrlo
-- de nuevo no tiene efecto si alguna parte ya se había aplicado a mano.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'combo_items'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.combo_items';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'provider_accounts'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.provider_accounts';
  END IF;
END $$;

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
