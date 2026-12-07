BEGIN;
SET LOCAL lock_timeout = '3s';

-- Cost the access rows saved with the subscription. For incomplete subscriptions, keep
-- the missing catalog components that already existed when the subscription was created.
CREATE OR REPLACE FUNCTION private.streaming_combo_components(p_subscription uuid)
RETURNS TABLE(item_id uuid, service_id uuid, service_name text, provider_account_id uuid, credential_email text, delivered boolean)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH actual AS MATERIALIZED (
    SELECT item.id, item.service_id, item.service_name, item.provider_account_id, item.credential_email,
      item.status IN ('active', 'confirmed') AS delivered
    FROM public.combo_subscription_items item WHERE item.subscription_id = p_subscription
  ), counts AS (
    SELECT a.service_id, count(*) AS quantity FROM actual a GROUP BY a.service_id
  ), expected AS (
    SELECT item.included_service_id AS service_id, coalesce(service.name, 'Servicio no disponible') AS service_name,
      row_number() OVER (PARTITION BY item.included_service_id ORDER BY item.created_at) AS position
    FROM public.subscriptions s
    JOIN public.combo_items item ON item.combo_service_id = s.service_id
    LEFT JOIN public.services service ON service.id = item.included_service_id
    WHERE s.id = p_subscription
      AND (item.created_at <= s.created_at OR NOT EXISTS (SELECT 1 FROM actual))
  )
  SELECT a.id, a.service_id, a.service_name, a.provider_account_id, a.credential_email, a.delivered FROM actual a
  UNION ALL
  SELECT NULL, e.service_id, e.service_name, NULL, NULL, false
  FROM expected e LEFT JOIN counts c ON c.service_id = e.service_id
  WHERE e.position > coalesce(c.quantity, 0);
$$;

REVOKE ALL ON FUNCTION private.streaming_combo_components(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.streaming_purchase_components(p_subscription uuid)
RETURNS TABLE(service_name text, cost_id uuid, unit_usd numeric)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH target AS (
    SELECT s.* FROM public.subscriptions s WHERE s.id = p_subscription
  ), accesses AS (
    SELECT part.service_name, part.service_id, part.provider_account_id,
      part.credential_email, part.item_id, NULL::uuid AS standalone_id, part.delivered
    FROM private.streaming_combo_components(p_subscription) part
    UNION ALL
    SELECT s.service_name, s.service_id, s.provider_account_id, s.credential_email, NULL::uuid, s.id, true
    FROM target s LEFT JOIN public.services svc ON svc.id = s.service_id
    WHERE lower(coalesce(svc.category, '')) <> 'combos'
      AND NOT EXISTS (SELECT 1 FROM public.combo_subscription_items ci WHERE ci.subscription_id = s.id)
      AND NOT EXISTS (SELECT 1 FROM public.combo_items ci WHERE ci.combo_service_id = s.service_id)
  )
  SELECT a.service_name, purchase.id, purchase.unit_usd
  FROM accesses a
  LEFT JOIN LATERAL (
    SELECT pp.id, pp.provider_account_id
    FROM public.provider_profiles pp
    WHERE (a.item_id IS NOT NULL AND pp.combo_item_id = a.item_id
      OR a.standalone_id IS NOT NULL AND pp.combo_item_id IS NULL AND pp.subscription_id = a.standalone_id)
      AND (a.provider_account_id IS NULL OR pp.provider_account_id = a.provider_account_id)
    ORDER BY pp.id LIMIT 1
  ) slot ON true
  LEFT JOIN LATERAL (
    SELECT candidates.ids[1] AS id
    FROM (SELECT private.stock_accounts_by_access(a.service_name,
      public._try_decrypt_legacy(a.credential_email, private.enc_key())) AS ids) candidates
    WHERE cardinality(candidates.ids) = 1
  ) legacy ON a.provider_account_id IS NULL AND slot.provider_account_id IS NULL AND a.credential_email IS NOT NULL
  LEFT JOIN LATERAL (
    SELECT (array_agg(candidate.id))[1] AS id, min(candidate.unit_usd) AS unit_usd
    FROM (
      SELECT pc.id, CASE WHEN pc.purchase_amount IS NOT NULL
        THEN pc.purchase_amount * coalesce(pc.purchase_usd_rate, 1) / nullif(pc.profiles_per_account, 0)
        ELSE pc.cost_per_profile END AS unit_usd
      FROM public.provider_costs pc
      WHERE a.delivered AND pc.is_active AND (
        pc.purchase_amount IS NOT NULL AND (
          pc.inventory_profile_id = slot.id
          OR pc.tipo = 'account' AND pc.provider_account_id = coalesce(a.provider_account_id, slot.provider_account_id, legacy.id)
        )
        OR pc.tipo = 'profile' AND pc.linked_subscription_id = p_subscription
          AND pc.service_id = a.service_id AND pc.inventory_profile_id IS NULL AND pc.provider_id IS NULL
          AND pc.cost_per_profile IS NOT NULL
      )
      ORDER BY CASE WHEN pc.inventory_profile_id = slot.id THEN 1
        WHEN pc.linked_subscription_id = p_subscription THEN 2 ELSE 3 END
      FETCH FIRST 1 ROW WITH TIES
    ) candidate
    HAVING count(*) = 1
  ) purchase ON true;
$$;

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
  ), components AS MATERIALIZED (
    SELECT s.id AS sub_id, part.service_id, part.service_name, part.provider_account_id,
      nullif(lower(btrim(public._try_decrypt_legacy(part.credential_email, private.enc_key()))), '') AS account_email,
      pp.id AS profile_id
    FROM selected s
    CROSS JOIN LATERAL private.streaming_combo_components(s.id) part
    LEFT JOIN LATERAL (
      SELECT p.id FROM public.provider_profiles p
      WHERE p.combo_item_id = part.item_id
        AND (part.provider_account_id IS NULL OR p.provider_account_id = part.provider_account_id)
      ORDER BY p.id LIMIT 1
    ) pp ON true
  ), priced AS (
    SELECT c.sub_id, coalesce(price.unit_cost, quote.unit_cost) AS unit_cost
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
    LEFT JOIN LATERAL (
      SELECT min(p.cost_per_account / nullif(p.profiles_per_account, 0)) AS unit_cost
      FROM public.providers p
      WHERE auth.role() IS DISTINCT FROM 'service_role'
        AND price.unit_cost IS NULL AND p.is_active AND p.service_id = c.service_id
        AND p.cost_per_account > 0 AND p.profiles_per_account > 0
      HAVING count(DISTINCT p.cost_per_account / nullif(p.profiles_per_account, 0)) = 1
    ) quote ON true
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

CREATE OR REPLACE FUNCTION public.admin_review_combo_margin(p_subscription_id uuid)
RETURNS TABLE(payment_id uuid, revenue_usd numeric, recorded_cost_usd numeric, suggested_usd numeric, components jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE latest record; suggested numeric; parts jsonb;
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;

  SELECT ph.id,
    CASE WHEN sale.payment_id IS NOT NULL THEN sale.revenue_usd ELSE private.streaming_payment_usd(ph.amount, ph.notes) END AS revenue,
    coalesce(sale.cost_usd, legacy.cost_usd) AS cost,
    CASE WHEN sale.cost_usd IS NOT NULL THEN sale.components ELSE legacy.components END AS applied
  INTO latest
  FROM public.payment_history ph
  LEFT JOIN public.streaming_sale_margins sale ON sale.payment_id = ph.id
  LEFT JOIN public.automatic_delivery_costs legacy ON sale.payment_id IS NULL
    AND legacy.payment_id = ph.merchant_payment_id AND legacy.subscription_id = ph.subscription_id
    AND jsonb_array_length(legacy.components) = greatest(1, (
      SELECT count(*) FROM private.streaming_combo_components(ph.subscription_id)
    ))
  WHERE ph.subscription_id = p_subscription_id AND ph.status = 'approved' AND ph.amount > 0 AND ph.gaming_order_id IS NULL
  ORDER BY coalesce(sale.sold_at, ph.updated_at, ph.created_at) DESC, ph.created_at DESC, ph.id DESC
  LIMIT 1;

  IF latest.cost IS NOT NULL THEN
    RETURN QUERY SELECT latest.id, latest.revenue, latest.cost, NULL::numeric, latest.applied;
    RETURN;
  END IF;

  SELECT CASE WHEN count(*) > 0 AND count(unit_usd) = count(*) THEN round(sum(unit_usd), 6) END,
    coalesce(jsonb_agg(to_jsonb(component) ORDER BY component.service_name), '[]'::jsonb)
    INTO suggested, parts
  FROM private.streaming_purchase_components(p_subscription_id) component;

  RETURN QUERY SELECT latest.id, latest.revenue, NULL::numeric, suggested, parts;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_combo_margin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_combo_margin(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.admin_streaming_sale_margins(p_start timestamptz, p_end timestamptz, p_offset integer DEFAULT 0)
RETURNS TABLE(payment_id uuid, subscription_id uuid, user_id uuid, service_name text, sold_at timestamptz,
  is_renewal boolean, revenue_usd numeric, cost_usd numeric, components jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT sale.payment_id, sale.subscription_id, sale.user_id, sale.service_name, sale.sold_at,
    sale.is_renewal, sale.revenue_usd, sale.cost_usd, sale.components
  FROM (
    SELECT sm.payment_id, sm.subscription_id, sm.user_id, sm.service_name, sm.sold_at, sm.is_renewal,
      sm.revenue_usd, sm.cost_usd, sm.components
    FROM public.streaming_sale_margins sm WHERE sm.sold_at >= p_start AND sm.sold_at < p_end
    UNION ALL
    SELECT ph.id, ph.subscription_id, ph.user_id, coalesce(s.service_name, a.service_name, 'Suscripción'),
      ph.created_at, coalesce(ph.is_renewal, false), private.streaming_payment_usd(ph.amount, ph.notes), a.cost_usd,
      coalesce(a.components, '[]'::jsonb)
    FROM public.payment_history ph
    LEFT JOIN public.subscriptions s ON s.id = ph.subscription_id
    LEFT JOIN public.automatic_delivery_costs a ON a.subscription_id = ph.subscription_id AND a.payment_id = ph.merchant_payment_id
      AND s.id IS NOT NULL AND jsonb_array_length(a.components) = greatest(1, (
        SELECT count(*) FROM private.streaming_combo_components(s.id)
      ))
    WHERE ph.created_at >= p_start AND ph.created_at < p_end AND ph.status = 'approved' AND ph.amount > 0
      AND ph.subscription_id IS NOT NULL AND ph.gaming_order_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.streaming_sale_margins sm WHERE sm.payment_id = ph.id)
  ) AS sale
  ORDER BY sale.sold_at DESC, sale.payment_id
  LIMIT 41 OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'services'
    ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.services;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
