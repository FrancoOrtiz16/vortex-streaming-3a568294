BEGIN;

CREATE OR REPLACE FUNCTION public.admin_combo_subscription_costs(p_subscription_ids uuid[])
RETURNS TABLE(subscription_id uuid, cost_usd numeric, recorded_cost_usd numeric, component_count integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
    AND NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false)
  THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH selected AS (
    SELECT s.id, s.service_id, s.service_name
    FROM public.subscriptions s
    WHERE s.id = ANY(p_subscription_ids)
  ), actual AS MATERIALIZED (
    SELECT s.id AS sub_id, ci.service_id, ci.service_name, ci.provider_account_id,
      nullif(lower(btrim(public._try_decrypt_legacy(ci.credential_email, private.enc_key()))), '') AS account_email,
      pp.id AS profile_id
    FROM selected s
    JOIN public.combo_subscription_items ci ON ci.subscription_id = s.id
    LEFT JOIN LATERAL (
      SELECT p.id FROM public.provider_profiles p
      WHERE p.combo_item_id = ci.id
        AND (ci.provider_account_id IS NULL OR p.provider_account_id = ci.provider_account_id)
      ORDER BY p.id LIMIT 1
    ) pp ON true
  ), components AS (
    SELECT * FROM actual
    UNION ALL
    SELECT s.id, catalog.included_service_id, svc.name, NULL::uuid, NULL::text, NULL::uuid
    FROM selected s
    JOIN public.combo_items catalog ON catalog.combo_service_id = s.service_id
    LEFT JOIN public.services svc ON svc.id = catalog.included_service_id
    WHERE NOT EXISTS (SELECT 1 FROM actual a WHERE a.sub_id = s.id)
  ), priced AS (
    SELECT c.sub_id, price.unit_cost
    FROM components c
    LEFT JOIN LATERAL (
      SELECT candidate.unit_cost
      FROM (
        SELECT coalesce(pc.cost_per_profile, pc.cost_per_account / nullif(pc.profiles_per_account, 0)) AS unit_cost,
          pc.updated_at, pc.id,
          CASE
            WHEN c.profile_id = pc.inventory_profile_id THEN 1
            WHEN pc.tipo = 'profile' AND pc.linked_subscription_id = c.sub_id
              AND pc.service_id = c.service_id AND pc.inventory_profile_id IS NULL THEN 2
            WHEN pc.tipo = 'account' AND c.provider_account_id = pc.provider_account_id THEN 3
            WHEN pc.tipo = 'account' AND c.account_email = nullif(lower(btrim(pc.account_email)), '')
              AND (c.service_id = pc.service_id OR lower(btrim(c.service_name)) = lower(btrim(pc.service_name)))
            THEN 4
            WHEN pc.tipo = 'profile' AND pc.inventory_profile_id IS NULL AND pc.linked_subscription_id IS NULL
              AND pc.provider_account_id IS NULL AND pc.service_id = c.service_id
            THEN 5
            WHEN pc.tipo = 'account' AND pc.provider_account_id IS NULL
              AND nullif(btrim(pc.account_email), '') IS NULL AND pc.linked_subscription_id IS NULL
              AND (pc.service_id = c.service_id OR (
                (pc.service_id IS NULL OR c.service_id IS NULL)
                AND lower(btrim(pc.service_name)) = lower(btrim(c.service_name))))
            THEN 6
          END AS rank
        FROM public.provider_costs pc
        WHERE pc.is_active
      ) candidate
      WHERE candidate.rank IS NOT NULL AND candidate.unit_cost IS NOT NULL
      ORDER BY candidate.rank, candidate.updated_at DESC NULLS LAST, candidate.id
      LIMIT 1
    ) price ON true
  ), totals AS (
    SELECT p.sub_id, CASE WHEN count(p.unit_cost) = count(*) THEN sum(p.unit_cost) END AS unit_total,
      count(*)::integer AS part_count
    FROM priced p GROUP BY p.sub_id
  )
  SELECT s.id, t.unit_total, recorded.cost_usd, coalesce(t.part_count, 0)
  FROM selected s
  LEFT JOIN totals t ON t.sub_id = s.id
  LEFT JOIN public.services svc ON svc.id = s.service_id
  LEFT JOIN LATERAL (
    SELECT ph.merchant_payment_id FROM public.payment_history ph
    WHERE ph.subscription_id = s.id AND ph.status = 'approved'
    ORDER BY ph.created_at DESC, ph.id DESC LIMIT 1
  ) latest ON t.part_count > 0
  LEFT JOIN public.automatic_delivery_costs recorded
    ON recorded.subscription_id = s.id AND recorded.payment_id = latest.merchant_payment_id
    AND recorded.service_name = s.service_name AND jsonb_array_length(recorded.components) = t.part_count
  WHERE t.part_count IS NOT NULL OR lower(btrim(svc.category)) = 'combos';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_combo_subscription_costs(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_combo_subscription_costs(uuid[]) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';

COMMIT;
