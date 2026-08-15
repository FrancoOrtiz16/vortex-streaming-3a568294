-- Un admin puede navegar la tienda y agregar cosas al carrito para probarla,
-- pero eso nunca debe contarse como un "carrito abandonado" de un cliente real.
CREATE OR REPLACE VIEW public.abandoned_carts_view
WITH (security_invoker = true) AS
SELECT
  cs.id,
  cs.user_id,
  cs.items,
  jsonb_array_length(cs.items) AS items_count,
  cs.subtotal,
  cs.created_at,
  cs.updated_at,
  p.display_name,
  p.email,
  p.phone,
  EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.user_id = cs.user_id AND o.created_at >= cs.updated_at
  ) AS converted
FROM public.cart_snapshots cs
LEFT JOIN public.profiles p ON p.user_id = cs.user_id
WHERE jsonb_array_length(cs.items) > 0
  AND NOT public.has_role(cs.user_id, 'admin'::app_role);
