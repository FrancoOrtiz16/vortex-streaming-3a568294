-- get_public_stock() tenía dos huecos que abrían la puerta a sobreventa:
--
-- 1. Nunca contaba combo_subscription_items (a diferencia de get_provider_stock,
--    que sí lo hace desde 20260813120000_...sql). Un perfil consumido por un
--    combo era invisible para el catálogo individual y para el cálculo de
--    stock de OTROS combos que comparten el mismo servicio.
--
-- 2. Solo contaba como "usado" lo que ya tenía credential_email asignado.
--    Toda suscripción (individual o de combo) arranca con credential_email
--    NULL (ver subscriptionManager.ts:151) y el admin lo llena a mano recién
--    al entregar la credencial — 100% manual. Entre la compra y esa entrega,
--    la venta era invisible para el stock: se veía cupo libre que en
--    realidad ya estaba vendido.
--
-- Este fix agrega una segunda fuente de "uso": ventas en cualquier estado no
-- terminal (todo excepto cancelled/expired/rejected) que todavía no tienen
-- credential_email, contadas por nombre de servicio en vez de por cuenta
-- específica (no hay forma de saber a qué cuenta se le asignará hasta que
-- el admin lo decida — eso requeriría la relación real FK, fuera de alcance
-- de este fix). Se excluyen explícitamente las suscripciones de tipo
-- "Cuenta Completa" (via services.account_type): esas no usan el cupo
-- compartido de provider_accounts, nunca lo usaron.
--
-- La función pasa de agrupar por cuenta de proveedor individual a agrupar
-- por nombre de servicio — es lo que todos sus consumidores (ProductCard,
-- get_combo_stock, get_combo_stock_breakdown) ya asumían de hecho, y evita
-- contar la demanda pendiente más de una vez cuando dos cuentas comparten
-- el mismo nombre.
CREATE OR REPLACE FUNCTION public.get_public_stock()
RETURNS TABLE(service_name text, profiles_available bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
  WITH capacity AS (
    SELECT pa.id, pa.service_name, pa.total_profiles, pa.credential_email
    FROM public.provider_accounts pa
    WHERE pa.is_active = true
  ),
  individual_matches AS (
    SELECT s.id, s.credential_email
    FROM public.subscriptions s
    WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
      AND s.credential_email IS NOT NULL
  ),
  combo_matches AS (
    SELECT ci.id, ci.credential_email
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')
      AND ci.credential_email IS NOT NULL
  ),
  individual_usage AS (
    SELECT c.id, count(m.id) AS used
    FROM capacity c
    LEFT JOIN individual_matches m
      ON public._try_decrypt_legacy(m.credential_email, private.enc_key()) = c.credential_email
    GROUP BY c.id
  ),
  combo_usage AS (
    SELECT c.id, count(m.id) AS used
    FROM capacity c
    LEFT JOIN combo_matches m
      ON public._try_decrypt_legacy(m.credential_email, private.enc_key()) = c.credential_email
    GROUP BY c.id
  ),
  by_name AS (
    SELECT
      c.service_name,
      sum(c.total_profiles) AS total_profiles,
      sum(coalesce(iu.used, 0)) AS individual_used,
      sum(coalesce(cu.used, 0)) AS combo_used
    FROM capacity c
    LEFT JOIN individual_usage iu ON iu.id = c.id
    LEFT JOIN combo_usage cu ON cu.id = c.id
    GROUP BY c.service_name
  ),
  pending_individual AS (
    SELECT s.service_name, count(*) AS pending_count
    FROM public.subscriptions s
    LEFT JOIN public.services sv ON sv.id = s.service_id
    WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
      AND s.credential_email IS NULL
      AND (
        sv.account_type IS NULL
        OR lower(sv.account_type) LIKE '%perfil%'
        OR lower(sv.account_type) LIKE '%pantalla%'
      )
    GROUP BY s.service_name
  ),
  pending_combo AS (
    SELECT ci.service_name, count(*) AS pending_count
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    LEFT JOIN public.services sv ON sv.id = ci.service_id
    WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')
      AND ci.credential_email IS NULL
      AND (
        sv.account_type IS NULL
        OR lower(sv.account_type) LIKE '%perfil%'
        OR lower(sv.account_type) LIKE '%pantalla%'
      )
    GROUP BY ci.service_name
  ),
  pending_by_name AS (
    SELECT service_name, sum(pending_count) AS pending_count
    FROM (
      SELECT * FROM pending_individual
      UNION ALL
      SELECT * FROM pending_combo
    ) p
    GROUP BY service_name
  )
  SELECT
    bn.service_name,
    bn.total_profiles - bn.individual_used - bn.combo_used - coalesce(pn.pending_count, 0) AS profiles_available
  FROM by_name bn
  LEFT JOIN pending_by_name pn
    ON lower(btrim(pn.service_name)) = lower(btrim(bn.service_name));
$function$;
