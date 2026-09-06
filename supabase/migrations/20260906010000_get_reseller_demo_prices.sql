-- RPC pública (sin verificación de rol, igual que get_public_stock) para el
-- modo demo de resellers: muestra a visitantes no autenticados los precios
-- que ya se configuraron en reseller_price_defaults, para atraer nuevos
-- resellers desde el sitio público. Solo incluye servicios con un default de
-- reseller configurado (custom_price o discount_percent) — si no hay ventaja
-- de precio configurada, no tiene sentido mostrarlo en la demo.
CREATE OR REPLACE FUNCTION public.get_reseller_demo_prices()
 RETURNS TABLE(
   service_id uuid,
   service_name text,
   group_name text,
   category_name text,
   plan_type text,
   duration_days integer,
   regular_price numeric,
   reseller_price numeric,
   category_sort_order integer,
   service_sort_order integer
 )
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  SELECT
    s.id AS service_id,
    s.name AS service_name,
    coalesce(s.group_name, s.name) AS group_name,
    coalesce(s.category, 'Otros') AS category_name,
    s.plan_type,
    s.duration_days,
    s.price AS regular_price,
    CASE
      WHEN d.custom_price IS NOT NULL THEN d.custom_price
      WHEN d.discount_percent IS NOT NULL THEN s.price * (1 - d.discount_percent / 100)
      ELSE s.price
    END AS reseller_price,
    coalesce(c.sort_order, 2147483647) AS category_sort_order,
    coalesce(s.sort_order, 0) AS service_sort_order
  FROM public.services s
  JOIN public.reseller_price_defaults d ON d.service_id = s.id
  LEFT JOIN public.categories c ON c.name = s.category
  WHERE s.is_available = true
    AND s.is_upcoming = false
    AND (d.custom_price IS NOT NULL OR d.discount_percent IS NOT NULL)
  ORDER BY coalesce(c.sort_order, 2147483647), coalesce(s.sort_order, 0);
$function$;
