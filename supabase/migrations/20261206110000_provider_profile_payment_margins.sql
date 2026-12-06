BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE INDEX IF NOT EXISTS payment_history_approved_subscription_idx
  ON public.payment_history(subscription_id)
  WHERE status = 'approved' AND amount > 0 AND gaming_order_id IS NULL;

CREATE OR REPLACE FUNCTION public.admin_provider_profile_payments(p_cost_ids uuid[])
RETURNS TABLE(
  cost_id uuid,
  subscription_id uuid,
  subscription_status text,
  configured_price numeric,
  payment_id uuid,
  approved_at timestamptz,
  revenue_usd numeric,
  applied_cost_usd numeric,
  is_renewal boolean,
  is_combo_component boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT pc.id, s.id, s.status::text, coalesce(s.reseller_sale_price, s.custom_price), latest.id, latest.approved_at, latest.revenue,
    CASE WHEN (
      jsonb_array_length(latest.components) = 1 AND latest.components->0->>'cost_id' = pc.id::text
      OR jsonb_array_length(latest.components) > 1 AND pc.service_id = s.service_id
    ) THEN latest.cost_usd END,
    coalesce(latest.is_renewal, false),
    pc.service_id IS NOT NULL AND pc.service_id IS DISTINCT FROM s.service_id AND EXISTS (
      SELECT 1 FROM public.combo_subscription_items ci WHERE ci.subscription_id = s.id
    )
  FROM public.provider_costs pc
  JOIN public.subscriptions s ON s.id = pc.linked_subscription_id
  LEFT JOIN LATERAL (
    SELECT ph.id, ph.is_renewal, sale.cost_usd, sale.components,
      coalesce(sale.sold_at, ph.updated_at, ph.created_at) AS approved_at,
      CASE WHEN sale.payment_id IS NOT NULL THEN sale.revenue_usd
        ELSE private.streaming_payment_usd(ph.amount, ph.notes) END AS revenue
    FROM public.payment_history ph
    LEFT JOIN public.streaming_sale_margins sale ON sale.payment_id = ph.id
    WHERE ph.subscription_id = s.id AND ph.status = 'approved' AND ph.amount > 0 AND ph.gaming_order_id IS NULL
    ORDER BY approved_at DESC, ph.created_at DESC, ph.id DESC
    LIMIT 1
  ) latest ON true
  WHERE public.has_role(auth.uid(), 'admin'::public.app_role)
    AND pc.tipo = 'profile' AND pc.id = ANY(p_cost_ids);
$$;

REVOKE ALL ON FUNCTION public.admin_provider_profile_payments(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_provider_profile_payments(uuid[]) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
