BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE public.streaming_sale_margins (
  payment_id uuid PRIMARY KEY,
  subscription_id uuid NOT NULL,
  user_id uuid NOT NULL,
  service_name text NOT NULL,
  sold_at timestamptz NOT NULL,
  is_renewal boolean NOT NULL,
  revenue_usd numeric,
  cost_usd numeric CHECK (cost_usd >= 0),
  components jsonb NOT NULL DEFAULT '[]',
  cost_recorded_at timestamptz
);
CREATE INDEX streaming_sale_margins_subscription_idx ON public.streaming_sale_margins(subscription_id, sold_at DESC);
CREATE INDEX streaming_sale_margins_date_idx ON public.streaming_sale_margins(sold_at DESC, payment_id);
ALTER TABLE public.streaming_sale_margins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.streaming_sale_margins FROM PUBLIC, anon, authenticated;
CREATE TRIGGER archive_streaming_sale_margins AFTER DELETE ON public.streaming_sale_margins
FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();

CREATE FUNCTION private.streaming_payment_usd(p_amount numeric, p_notes text)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE metadata jsonb; currency text; rate numeric;
BEGIN
  BEGIN
    metadata := p_notes::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN metadata := NULL;
  END;
  currency := upper(coalesce(metadata->>'payment_currency', 'USD'));
  IF currency IN ('USD', 'USDT') THEN RETURN p_amount; END IF;
  IF currency = 'VES' AND (metadata->>'exchange_rate') ~ '^[0-9]+([.][0-9]+)?$' THEN
    rate := (metadata->>'exchange_rate')::numeric;
    RETURN round(p_amount / nullif(rate, 0), 2);
  END IF;
  RETURN NULL;
END;
$$;

-- Use a paid stock item or a cost entered explicitly for this subscription.
-- Estimated supplier tariffs and the number of active profiles are irrelevant.
CREATE FUNCTION private.streaming_purchase_components(p_subscription uuid)
RETURNS TABLE(service_name text, cost_id uuid, unit_usd numeric)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH target AS (
    SELECT s.* FROM public.subscriptions s WHERE s.id = p_subscription
  ), accesses AS (
    SELECT part.service_name, part.service_id, part.provider_account_id,
      part.credential_email, part.id AS item_id, NULL::uuid AS standalone_id
    FROM target s JOIN public.combo_subscription_items part ON part.subscription_id = s.id
    WHERE part.status IN ('active', 'confirmed')
    UNION ALL
    SELECT s.service_name, s.service_id, s.provider_account_id, s.credential_email, NULL::uuid, s.id
    FROM target s LEFT JOIN public.services svc ON svc.id = s.service_id
    WHERE lower(coalesce(svc.category, '')) <> 'combos'
      AND NOT EXISTS (SELECT 1 FROM public.combo_subscription_items ci WHERE ci.subscription_id = s.id)
      AND NOT EXISTS (SELECT 1 FROM public.combo_items ci WHERE ci.combo_service_id = s.service_id)
  ), complete AS (
    SELECT (SELECT count(*) FROM accesses) AS actual, (
      SELECT count(*) FROM public.combo_subscription_items ci WHERE ci.subscription_id = p_subscription
    ) AS expected
  )
  SELECT a.service_name, purchase.id, purchase.unit_usd
  FROM accesses a CROSS JOIN complete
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
      WHERE pc.is_active AND (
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
  ) purchase ON true
  WHERE complete.expected = 0 OR complete.actual = complete.expected;
$$;

CREATE FUNCTION private.finish_streaming_sale_cost(p_payment uuid)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE sale public.streaming_sale_margins%ROWTYPE; total numeric; details jsonb;
BEGIN
  SELECT * INTO sale FROM public.streaming_sale_margins sm WHERE sm.payment_id = p_payment AND sm.cost_usd IS NULL;
  IF NOT FOUND THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.id = sale.subscription_id AND
    (s.status IN ('active', 'confirmed') OR sale.is_renewal AND s.status = 'pending_approval')) THEN
    RETURN;
  END IF;

  SELECT CASE WHEN count(*) > 0 AND count(unit_usd) = count(*) THEN sum(unit_usd) END,
    coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
  INTO total, details
  FROM private.streaming_purchase_components(sale.subscription_id) c;

  IF total IS NOT NULL THEN
    UPDATE public.streaming_sale_margins SET cost_usd = total, components = details, cost_recorded_at = now()
    WHERE payment_id = p_payment AND cost_usd IS NULL;
  END IF;
END;
$$;

CREATE FUNCTION private.record_streaming_sale()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.subscription_id IS NULL OR NEW.gaming_order_id IS NOT NULL OR NEW.status <> 'approved' OR NEW.amount <= 0 THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'approved' THEN RETURN NEW; END IF;
  INSERT INTO public.streaming_sale_margins (payment_id, subscription_id, user_id, service_name, sold_at,
    is_renewal, revenue_usd)
  SELECT NEW.id, s.id, NEW.user_id, s.service_name, now(), coalesce(NEW.is_renewal, false),
    private.streaming_payment_usd(NEW.amount, NEW.notes)
  FROM public.subscriptions s WHERE s.id = NEW.subscription_id
  ON CONFLICT (payment_id) DO NOTHING;
  PERFORM private.finish_streaming_sale_cost(NEW.id);
  RETURN NEW;
END;
$$;

CREATE FUNCTION private.finish_latest_streaming_sale()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE sub_id uuid; latest uuid;
BEGIN
  IF TG_TABLE_NAME = 'subscriptions' AND to_jsonb(OLD)->>'status' = 'pending_approval' THEN
    RETURN NEW;
  END IF;
  sub_id := CASE WHEN TG_TABLE_NAME = 'subscriptions' THEN (to_jsonb(NEW)->>'id')::uuid
    ELSE (to_jsonb(NEW)->>'subscription_id')::uuid END;
  SELECT sm.payment_id INTO latest FROM public.streaming_sale_margins sm
  WHERE sm.subscription_id = sub_id ORDER BY sm.sold_at DESC, sm.payment_id DESC LIMIT 1;
  IF latest IS NOT NULL THEN PERFORM private.finish_streaming_sale_cost(latest); END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.streaming_payment_usd(numeric, text), private.streaming_purchase_components(uuid),
  private.finish_streaming_sale_cost(uuid), private.record_streaming_sale(), private.finish_latest_streaming_sale()
FROM PUBLIC, anon, authenticated;

LOCK TABLE public.combo_subscription_items, public.payment_history, public.subscriptions IN SHARE ROW EXCLUSIVE MODE NOWAIT;
CREATE OR REPLACE TRIGGER record_streaming_sale AFTER INSERT OR UPDATE OF status ON public.payment_history
FOR EACH ROW EXECUTE FUNCTION private.record_streaming_sale();
CREATE OR REPLACE TRIGGER finish_streaming_sale_on_subscription AFTER UPDATE OF status, provider_account_id, credential_email ON public.subscriptions
FOR EACH ROW EXECUTE FUNCTION private.finish_latest_streaming_sale();
CREATE OR REPLACE TRIGGER finish_streaming_sale_on_combo AFTER INSERT OR UPDATE OF status, provider_account_id, credential_email ON public.combo_subscription_items
FOR EACH ROW EXECUTE FUNCTION private.finish_latest_streaming_sale();

CREATE FUNCTION public.admin_streaming_sale_margins(p_start timestamptz, p_end timestamptz, p_offset integer DEFAULT 0)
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
        SELECT count(*) FROM public.combo_subscription_items ci WHERE ci.subscription_id = s.id
      ))
    WHERE ph.created_at >= p_start AND ph.created_at < p_end AND ph.status = 'approved' AND ph.amount > 0
      AND ph.subscription_id IS NOT NULL AND ph.gaming_order_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.streaming_sale_margins sm WHERE sm.payment_id = ph.id)
  ) AS sale
  ORDER BY sale.sold_at DESC, sale.payment_id
  LIMIT 41 OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;

CREATE FUNCTION public.admin_latest_streaming_margins(p_subscription_ids uuid[])
RETURNS TABLE(subscription_id uuid, revenue_usd numeric, cost_usd numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT DISTINCT ON (sale.subscription_id) sale.subscription_id, sale.revenue_usd, sale.cost_usd
  FROM public.streaming_sale_margins sale
  WHERE public.has_role(auth.uid(), 'admin'::public.app_role) AND sale.subscription_id = ANY(p_subscription_ids)
  ORDER BY sale.subscription_id, sale.sold_at DESC, sale.payment_id DESC;
$$;

CREATE FUNCTION public.admin_reconcile_streaming_sale(p_payment uuid, p_expected_cost numeric DEFAULT NULL)
RETURNS TABLE(suggested_usd numeric, components jsonb, saved boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ph public.payment_history%ROWTYPE; total numeric; details jsonb; changed integer;
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO ph FROM public.payment_history p WHERE p.id = p_payment AND p.status = 'approved'
    AND p.amount > 0 AND p.subscription_id IS NOT NULL AND p.gaming_order_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venta no disponible'; END IF;

  SELECT CASE WHEN count(*) > 0 AND count(unit_usd) = count(*) THEN round(sum(unit_usd), 6) END,
    coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
  INTO total, details FROM private.streaming_purchase_components(ph.subscription_id) c;
  IF p_expected_cost IS NULL THEN RETURN QUERY SELECT total, details, false; RETURN; END IF;
  IF total IS NULL OR total <> p_expected_cost THEN
    RAISE EXCEPTION 'Los costos disponibles cambiaron. Revisa la venta de nuevo.';
  END IF;

  INSERT INTO public.streaming_sale_margins AS saved_sale (payment_id, subscription_id, user_id, service_name, sold_at,
    is_renewal, revenue_usd, cost_usd, components, cost_recorded_at)
  SELECT ph.id, s.id, ph.user_id, s.service_name, ph.created_at, coalesce(ph.is_renewal, false),
    private.streaming_payment_usd(ph.amount, ph.notes), total, details, now()
  FROM public.subscriptions s WHERE s.id = ph.subscription_id
  ON CONFLICT (payment_id) DO UPDATE SET cost_usd = excluded.cost_usd, components = excluded.components, cost_recorded_at = now()
  WHERE saved_sale.cost_usd IS NULL;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN QUERY SELECT total, details, changed > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_streaming_sale_margins(timestamptz, timestamptz, integer),
  public.admin_latest_streaming_margins(uuid[]), public.admin_reconcile_streaming_sale(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_streaming_sale_margins(timestamptz, timestamptz, integer),
  public.admin_latest_streaming_margins(uuid[]), public.admin_reconcile_streaming_sale(uuid, numeric) TO authenticated;
GRANT SELECT ON public.streaming_sale_margins TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
