REVOKE INSERT, UPDATE, DELETE ON public.binance_payments FROM PUBLIC, anon, authenticated;

ALTER TABLE public.binance_payments
  ADD COLUMN delivery_lines jsonb,
  ADD COLUMN delivery_status text CHECK (delivery_status IN ('pending', 'delivered', 'manual'));

-- Locking the account and using its configured capacity protects stock shared
-- with historical assignments that predate the numbered profiles.
ALTER TABLE public.payment_history
  ADD COLUMN merchant_payment_id uuid REFERENCES public.binance_payments(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX payment_history_merchant_subscription
  ON public.payment_history (merchant_payment_id, subscription_id) WHERE merchant_payment_id IS NOT NULL;

CREATE FUNCTION private.automatic_profile_stock()
RETURNS TABLE(profile_id uuid, account_id uuid, service_key text, expiry_date date)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH free AS (
    SELECT pp.id, pp.provider_account_id, lower(btrim(pa.service_name)) AS service_key, pa.expiry_date,
      row_number() OVER (PARTITION BY pa.id ORDER BY pp.slot) AS position,
      pa.total_profiles - (
        SELECT count(*) FROM public.subscriptions s WHERE s.provider_account_id = pa.id
          AND s.status NOT IN ('cancelled', 'expired', 'rejected')
      ) - (
        SELECT count(*) FROM public.combo_subscription_items ci WHERE ci.provider_account_id = pa.id
          AND ci.status NOT IN ('cancelled', 'expired', 'rejected', 'esperando_reposicion')
      ) AS remaining
    FROM public.provider_profiles pp
    JOIN public.provider_accounts pa ON pa.id = pp.provider_account_id
    WHERE NOT pp.blocked AND pp.subscription_id IS NULL AND pp.slot <= pa.total_profiles
      AND pa.is_active AND (pa.expiry_date IS NULL OR pa.expiry_date >= current_date)
      AND nullif(pa.credential_email, '') IS NOT NULL AND nullif(pa.credential_password, '') IS NOT NULL
  )
  SELECT id, provider_account_id, service_key, expiry_date FROM free WHERE position <= remaining;
$$;

CREATE FUNCTION public.get_immediate_delivery_services()
RETURNS TABLE(service_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH inventory AS MATERIALIZED (SELECT * FROM private.automatic_profile_stock())
  SELECT s.id FROM public.services s
  WHERE s.is_available AND NOT s.is_upcoming AND NOT s.manual_out_of_stock AND s.automatic_delivery
    AND NOT s.requires_email AND NOT s.requires_password
    AND public.plan_type_days(s.plan_type, s.duration_days) > 0
    AND CASE WHEN s.category <> 'Combos' THEN
      EXISTS (SELECT 1 FROM inventory stock
        WHERE stock.service_key = lower(btrim(s.name))
          AND (stock.expiry_date IS NULL OR stock.expiry_date >= current_date + public.plan_type_days(s.plan_type, s.duration_days)))
    ELSE
      EXISTS (SELECT 1 FROM public.combo_items ci WHERE ci.combo_service_id = s.id)
      AND NOT EXISTS (
        SELECT 1 FROM (
          SELECT lower(btrim(part.name)) AS service_key, count(*) AS needed,
            bool_or(part.id IS NULL OR part.manual_out_of_stock OR part.requires_email
              OR part.requires_password OR part.category = 'Combos') AS manual_only
          FROM public.combo_items ci
          LEFT JOIN public.services part ON part.id = ci.included_service_id
          WHERE ci.combo_service_id = s.id
          GROUP BY lower(btrim(part.name))
        ) required
        WHERE required.manual_only OR required.needed > (
          SELECT count(*) FROM inventory stock
          WHERE stock.service_key = required.service_key
            AND (stock.expiry_date IS NULL OR stock.expiry_date >= current_date + public.plan_type_days(s.plan_type, s.duration_days))
        )
      )
    END;
$$;

REVOKE EXECUTE ON FUNCTION private.automatic_profile_stock() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_immediate_delivery_services() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_immediate_delivery_services() TO anon, authenticated;

ALTER TABLE public.provider_costs
  ADD COLUMN inventory_profile_id uuid REFERENCES public.provider_profiles(id) ON DELETE SET NULL,
  ADD COLUMN purchase_amount numeric CHECK (purchase_amount >= 0),
  ADD COLUMN purchase_currency text CHECK (purchase_currency ~ '^[A-Z]{3,5}$'),
  ADD COLUMN purchase_usd_rate numeric CHECK (purchase_usd_rate > 0),
  ADD COLUMN purchase_provider text;
CREATE UNIQUE INDEX provider_cost_inventory_profile ON public.provider_costs(inventory_profile_id)
  WHERE inventory_profile_id IS NOT NULL;

CREATE TABLE public.automatic_delivery_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid REFERENCES public.binance_payments(id) ON DELETE SET NULL,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  service_name text NOT NULL,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  revenue_usd numeric NOT NULL,
  cost_usd numeric,
  components jsonb NOT NULL,
  UNIQUE (payment_id, subscription_id)
);
ALTER TABLE public.automatic_delivery_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.automatic_delivery_costs FROM PUBLIC, anon, authenticated;
CREATE TRIGGER archive_deleted_automatic_delivery_costs AFTER DELETE ON public.automatic_delivery_costs
  FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();

CREATE FUNCTION public.admin_stock_costs(p_account uuid)
RETURNS TABLE(profile_id uuid, amount numeric, currency text, usd_rate numeric, provider text, unit_usd numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT ON (pc.inventory_profile_id) pc.inventory_profile_id,
    coalesce(pc.purchase_amount, pc.cost_per_account), coalesce(pc.purchase_currency, 'USD'),
    coalesce(pc.purchase_usd_rate, 1), coalesce(pc.purchase_provider, p.name),
    pc.cost_per_account / greatest(pc.profiles_per_account,1)
  FROM public.provider_costs pc LEFT JOIN public.providers p ON p.id=pc.provider_id
  WHERE public.has_role(auth.uid(), 'admin') AND pc.is_active
    AND ((pc.provider_account_id = p_account AND pc.tipo = 'account') OR EXISTS (
      SELECT 1 FROM public.provider_profiles pp WHERE pp.id=pc.inventory_profile_id AND pp.provider_account_id=p_account))
  ORDER BY pc.inventory_profile_id, pc.updated_at DESC NULLS LAST, pc.id;
$$;

CREATE FUNCTION public.admin_save_stock_cost(p_account uuid, p_profile uuid, p_amount numeric,
  p_currency text, p_usd_rate numeric, p_provider text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  account public.provider_accounts%ROWTYPE;
  existing uuid;
  units integer;
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'), false) THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF p_amount IS NULL OR p_amount < 0 OR p_amount > 100000000 OR p_currency IS NULL
    OR p_currency !~ '^[A-Z]{3,5}$' OR p_usd_rate IS NULL OR p_usd_rate <= 0 OR p_usd_rate > 1000000
    OR nullif(btrim(p_provider),'') IS NULL OR length(p_provider) > 160
    THEN RAISE EXCEPTION 'Costo, proveedor o moneda inválidos'; END IF;
  SELECT * INTO STRICT account FROM public.provider_accounts WHERE id=p_account FOR UPDATE;
  IF p_profile IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.provider_profiles WHERE id=p_profile AND provider_account_id=p_account
  ) THEN RAISE EXCEPTION 'El perfil no pertenece a la cuenta'; END IF;
  units := CASE WHEN p_profile IS NULL THEN account.total_profiles ELSE 1 END;
  SELECT id INTO existing FROM public.provider_costs pc
    WHERE (p_profile IS NULL AND pc.tipo='account' AND pc.provider_account_id=p_account)
      OR (p_profile IS NOT NULL AND pc.inventory_profile_id=p_profile)
    ORDER BY pc.is_active DESC NULLS LAST, pc.updated_at DESC NULLS LAST, pc.id LIMIT 1 FOR UPDATE;
  IF existing IS NOT NULL THEN
    UPDATE public.provider_costs SET cost_per_account=round(p_amount*p_usd_rate,6), profiles_per_account=units,
      purchase_amount=p_amount, purchase_currency=p_currency, purchase_usd_rate=p_usd_rate,
      purchase_provider=btrim(p_provider), is_active=true, updated_at=now() WHERE id=existing;
  ELSE
    INSERT INTO public.provider_costs (service_name, tipo, provider_account_id, inventory_profile_id, is_active,
      cost_per_account, profiles_per_account, purchase_amount, purchase_currency, purchase_usd_rate, purchase_provider)
    VALUES (account.service_name, CASE WHEN p_profile IS NULL THEN 'account' ELSE 'profile' END,
      CASE WHEN p_profile IS NULL THEN account.id END, p_profile, true,
      round(p_amount*p_usd_rate,6), units, p_amount, p_currency, p_usd_rate, btrim(p_provider));
  END IF;
END;
$$;

CREATE FUNCTION public.admin_automatic_delivery_margins()
RETURNS TABLE(id uuid, subscription_id uuid, service_name text, delivered_at timestamptz,
  revenue_usd numeric, cost_usd numeric, margin_usd numeric, inventory_total_usd numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.id, c.subscription_id, c.service_name, c.delivered_at, c.revenue_usd, c.cost_usd,
    c.revenue_usd-c.cost_usd,
    (SELECT coalesce(sum(pc.cost_per_account),0) FROM public.provider_costs pc WHERE pc.is_active)
  FROM public.automatic_delivery_costs c
  WHERE public.has_role(auth.uid(), 'admin')
  ORDER BY c.delivered_at DESC, c.id
  LIMIT 100;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_stock_costs(uuid),
  public.admin_save_stock_cost(uuid,uuid,numeric,text,numeric,text), public.admin_automatic_delivery_margins()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_stock_costs(uuid),
  public.admin_save_stock_cost(uuid,uuid,numeric,text,numeric,text), public.admin_automatic_delivery_margins()
  TO authenticated;

CREATE FUNCTION private.snapshot_automatic_delivery_cost(p_payment_id uuid, p_sub uuid, p_revenue numeric)
RETURNS void LANGUAGE sql SET search_path = public, pg_temp AS $$
  WITH assigned AS (
    SELECT s.service_name, s.provider_account_id, pp.id AS profile_id FROM public.subscriptions s
      LEFT JOIN public.provider_profiles pp ON pp.subscription_id=s.id AND pp.combo_item_id IS NULL
      WHERE s.id=p_sub AND s.provider_account_id IS NOT NULL
    UNION ALL
    SELECT ci.service_name, ci.provider_account_id, pp.id FROM public.combo_subscription_items ci
      LEFT JOIN public.provider_profiles pp ON pp.combo_item_id=ci.id
      WHERE ci.subscription_id=p_sub AND ci.provider_account_id IS NOT NULL
  ), applied AS (
    SELECT a.*, cost.id AS cost_id, cost.cost_per_account/greatest(cost.profiles_per_account,1) AS unit_usd
    FROM assigned a LEFT JOIN LATERAL (
      SELECT pc.id,pc.cost_per_account,pc.profiles_per_account FROM public.provider_costs pc WHERE pc.is_active AND (
        pc.inventory_profile_id=a.profile_id OR (pc.tipo='account' AND pc.provider_account_id=a.provider_account_id)
      ) ORDER BY (pc.inventory_profile_id IS NOT NULL) DESC, pc.updated_at DESC NULLS LAST, pc.id LIMIT 1
    ) cost ON true
  )
  INSERT INTO public.automatic_delivery_costs (payment_id, subscription_id, service_name, revenue_usd, cost_usd, components)
  SELECT p_payment_id, p_sub, (SELECT s.service_name FROM public.subscriptions s WHERE s.id=p_sub), p_revenue,
    CASE WHEN count(*) > 0 AND count(unit_usd)=count(*) THEN sum(unit_usd) END,
    coalesce(jsonb_agg(to_jsonb(applied)), '[]'::jsonb) FROM applied;
$$;
REVOKE EXECUTE ON FUNCTION private.snapshot_automatic_delivery_cost(uuid,uuid,numeric) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.deliver_binance_profiles(p_payment_id uuid)
RETURNS text
LANGUAGE plpgsql SET search_path = public, extensions, pg_temp AS $$
DECLARE
  payment public.binance_payments%ROWTYPE;
  line jsonb;
  sub public.subscriptions%ROWTYPE;
  plan public.services%ROWTYPE;
  component record;
  slot public.provider_profiles%ROWTYPE;
  account public.provider_accounts%ROWTYPE;
  target_end timestamptz;
  key text;
  pin text;
  renew boolean;
  days integer;
  component_count integer;
  recorded_components jsonb;
BEGIN
  SELECT * INTO STRICT payment FROM public.binance_payments WHERE id = p_payment_id FOR UPDATE;
  IF payment.status <> 'paid' THEN RETURN NULL; END IF;
  IF payment.delivery_status = 'delivered' THEN RETURN payment.delivery_status; END IF;
  IF payment.delivery_lines IS NULL THEN RETURN 'manual'; END IF;

  -- Savepoint. A shortage unwinds every allocation, including earlier
  -- components, while retaining the confirmed payment in the outer transaction.
  BEGIN
    FOR line IN SELECT value FROM jsonb_array_elements(payment.delivery_lines) ORDER BY value->>'subscription_id'
    LOOP
      renew := (line->>'renewal')::boolean;
      days := (line->>'days')::integer;
      IF renew THEN
        SELECT * INTO STRICT sub FROM public.subscriptions
          WHERE id = (line->>'subscription_id')::uuid AND user_id = payment.user_id FOR UPDATE;
        IF sub.next_renewal IS DISTINCT FROM (line->>'base_expiry')::timestamptz
          OR sub.status NOT IN ('active', 'expired', 'renewal_requested') THEN
          RAISE EXCEPTION 'El estado de la suscripción cambió' USING ERRCODE = 'PZ002';
        END IF;
      END IF;
      SELECT * INTO STRICT plan FROM public.services WHERE id = (line->>'service_id')::uuid;
      IF NOT plan.automatic_delivery OR plan.manual_out_of_stock THEN
        RAISE EXCEPTION 'Plan no disponible para entrega automática' USING ERRCODE = 'PZ002';
      END IF;
      target_end := (CASE WHEN renew THEN greatest(now(), sub.next_renewal) ELSE now() END)
        + make_interval(days => days);
      IF NOT renew THEN
        INSERT INTO public.subscriptions (id, user_id, owner_id, service_id, service_name, next_renewal,
          duration_days, purchase_days, status, custom_price)
        VALUES ((line->>'subscription_id')::uuid, payment.user_id, plan.owner_id, plan.id, plan.name, target_end,
          days, CASE WHEN (line->>'base_days')::integer <> days THEN days END, 'pending_approval', (line->>'amount')::numeric)
        RETURNING * INTO sub;
        IF plan.category = 'Combos' THEN
          INSERT INTO public.combo_subscription_items (subscription_id, service_id, service_name, sort_order, status)
          SELECT sub.id, (part->>0)::uuid, part->>1, (part->>2)::integer, 'pending_approval'
          FROM jsonb_array_elements(line->'components') part;
        END IF;
      END IF;
      IF renew AND plan.category = 'Combos' THEN
        SELECT coalesce(jsonb_agg(jsonb_build_array(ci.id, ci.service_id, ci.service_name) ORDER BY ci.id), '[]'::jsonb)
          INTO recorded_components FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id;
        IF recorded_components IS DISTINCT FROM line->'components' THEN
          RAISE EXCEPTION 'Cambió la composición del combo' USING ERRCODE = 'PZ002';
        END IF;
      END IF;
      component_count := 0;
      FOR component IN
        SELECT ci.id, ci.service_name, ci.provider_account_id FROM public.combo_subscription_items ci
          WHERE ci.subscription_id = sub.id AND plan.category = 'Combos'
        UNION ALL
        SELECT NULL::uuid, plan.name, sub.provider_account_id WHERE plan.category <> 'Combos'
        ORDER BY 2, 1
      LOOP
        component_count := component_count + 1;
        key := lower(btrim(component.service_name));
        -- Keep a SQL-backed slot or a legacy assignment on a live renewal.
        IF renew AND sub.next_renewal > now() AND component.provider_account_id IS NOT NULL THEN
          PERFORM 1 FROM public.provider_accounts pa WHERE pa.id = component.provider_account_id AND pa.is_active
            AND (pa.expiry_date IS NULL OR pa.expiry_date >= target_end::date) FOR UPDATE;
          IF NOT FOUND THEN RAISE EXCEPTION 'La vigencia de la cuenta es insuficiente' USING ERRCODE = 'PZ001'; END IF;
          CONTINUE;
        END IF;

        -- Released assignments have no claim on the old slot.
        UPDATE public.provider_profiles pp SET subscription_id = NULL, combo_item_id = NULL
          WHERE pp.subscription_id = sub.id AND pp.combo_item_id IS NOT DISTINCT FROM component.id;
        IF renew AND sub.next_renewal <= now() THEN
          IF component.id IS NULL THEN
            UPDATE public.subscriptions SET provider_account_id = NULL WHERE id = sub.id;
          ELSE
            UPDATE public.combo_subscription_items SET provider_account_id = NULL WHERE id = component.id;
          END IF;
        END IF;
        SELECT pp.* INTO slot
          FROM private.automatic_profile_stock() stock
          JOIN public.provider_profiles pp ON pp.id = stock.profile_id
          JOIN public.provider_accounts pa ON pa.id = stock.account_id
          WHERE stock.service_key = key AND (pa.expiry_date IS NULL OR pa.expiry_date >= target_end::date)
          ORDER BY pa.expiry_date NULLS LAST, pa.id, pp.slot
          FOR UPDATE OF pa, pp SKIP LOCKED LIMIT 1;
        IF NOT FOUND THEN RAISE EXCEPTION 'Sin perfiles disponibles' USING ERRCODE = 'PZ001'; END IF;
        -- Refresh capacity after taking the account lock.
        IF NOT EXISTS (SELECT 1 FROM private.automatic_profile_stock() stock WHERE stock.profile_id = slot.id)
          THEN RAISE EXCEPTION 'Sin perfiles disponibles' USING ERRCODE = 'PZ001'; END IF;
        SELECT * INTO STRICT account FROM public.provider_accounts WHERE id = slot.provider_account_id;
        pin := CASE WHEN slot.encrypted_pin IS NOT NULL
          THEN public._try_decrypt_legacy(slot.encrypted_pin, private.enc_key()) END;
        UPDATE public.provider_profiles SET subscription_id = sub.id, combo_item_id = component.id WHERE id = slot.id;
        IF component.id IS NULL THEN
          UPDATE public.subscriptions SET provider_account_id = account.id, profile_name = slot.name,
            profile_pin = pin, credential_email = account.credential_email, credential_password = account.credential_password
          WHERE id = sub.id;
        ELSE
          UPDATE public.combo_subscription_items SET provider_account_id = account.id, profile_name = slot.name,
            profile_pin = pin, credential_email = account.credential_email, credential_password = account.credential_password,
            status = 'active'
          WHERE id = component.id;
        END IF;
      END LOOP;
      IF component_count = 0 THEN RAISE EXCEPTION 'Combo incompleto' USING ERRCODE = 'PZ002'; END IF;

      UPDATE public.subscriptions SET status = 'active', next_renewal = target_end,
        last_renewal = CASE WHEN renew THEN now() ELSE last_renewal END, renewal_requested_at = NULL
      WHERE id = sub.id;
      PERFORM private.snapshot_automatic_delivery_cost(payment.id, sub.id, (line->>'amount')::numeric);
      INSERT INTO public.payment_history (user_id, subscription_id, amount, status, method, is_renewal, notes, renewal_days, renewal_service_id, merchant_payment_id)
      VALUES (payment.user_id, sub.id, (line->>'amount')::numeric, 'approved', 'Binance Pay', renew,
        jsonb_build_object('merchant_trade_no', payment.merchant_trade_no, 'source', 'automatic_delivery')::text,
        CASE WHEN renew THEN days END, (line->>'renewal_service_id')::uuid, payment.id);
    END LOOP;
    UPDATE public.binance_payments SET delivery_status = 'delivered' WHERE id = payment.id;
    RETURN 'delivered';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN
    UPDATE public.binance_payments SET delivery_status = 'pending' WHERE id = payment.id;
    RETURN 'pending';
  WHEN SQLSTATE 'PZ002' THEN
    UPDATE public.binance_payments SET delivery_status = 'manual' WHERE id = payment.id;
    RETURN 'manual';
  END;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.deliver_binance_profiles(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.retry_binance_delivery(p_payment_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.binance_payments p WHERE p.id = p_payment_id
      AND public.has_role(auth.uid(), 'admin')
  ) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  RETURN private.deliver_binance_profiles(p_payment_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.retry_binance_delivery(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retry_binance_delivery(uuid) TO authenticated, service_role;

CREATE FUNCTION public.prepare_binance_checkout(p_id uuid, p_lines jsonb, p_total numeric)
RETURNS public.binance_payments
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  buyer uuid := auth.uid();
  entry jsonb;
  plan public.services%ROWTYPE;
  priced_plan public.services%ROWTYPE;
  sub public.subscriptions%ROWTYPE;
  payment public.binance_payments%ROWTYPE;
  lines jsonb := '[]';
  subscriptions uuid[] := '{}';
  price numeric;
  total numeric := 0;
  days integer;
  base_days integer;
  quantity integer;
  renewal_id uuid;
  price_variant uuid;
  prepared_sub_id uuid;
  components jsonb;
  override record;
BEGIN
  IF buyer IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('merchant checkout:' || buyer, 0));
  SELECT * INTO payment FROM public.binance_payments WHERE id = p_id AND user_id = buyer;
  IF FOUND THEN RETURN payment; END IF;
  IF (SELECT count(*) FROM public.binance_payments b WHERE b.user_id = buyer
    AND b.delivery_lines IS NOT NULL AND b.created_at >= now() - interval '1 minute') >= 5
    THEN RAISE EXCEPTION 'Demasiados intentos. Espera un momento.'; END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 30
    THEN RAISE EXCEPTION 'Carrito inválido'; END IF;

  FOR entry IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    renewal_id := (entry->>'subscription_id')::uuid;
    quantity := (entry->>'quantity')::integer;
    IF quantity IS NULL OR quantity NOT BETWEEN 1 AND 30 OR cardinality(subscriptions) + quantity > 30
      THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;
    IF renewal_id IS NOT NULL THEN
      SELECT * INTO STRICT sub FROM public.subscriptions
        WHERE id = renewal_id AND user_id = buyer AND status IN ('active', 'expired', 'renewal_requested') FOR UPDATE;
      IF quantity <> 1 OR renewal_id = ANY(subscriptions) OR EXISTS (
        SELECT 1 FROM public.binance_payments b WHERE b.user_id = buyer AND renewal_id = ANY(b.subscription_ids)
          AND b.delivery_lines IS NOT NULL
          AND (b.status = 'pending' OR (b.status = 'paid' AND b.delivery_status IN ('pending', 'manual')))
      ) THEN RAISE EXCEPTION 'La suscripción ya tiene una renovación en proceso'; END IF;
    END IF;
    SELECT * INTO STRICT plan FROM public.services WHERE owner_id IS NOT DISTINCT FROM public.current_tenant_owner()
      AND id = CASE WHEN renewal_id IS NULL
      THEN (entry->>'service_id')::uuid ELSE sub.service_id END;
    IF NOT plan.automatic_delivery OR plan.manual_out_of_stock OR plan.is_upcoming
      OR plan.requires_password OR plan.requires_email OR (renewal_id IS NULL AND NOT plan.is_available)
      OR (renewal_id IS NOT NULL AND NOT plan.is_renewable) THEN
      RAISE EXCEPTION 'Este plan requiere verificación manual';
    END IF;
    IF EXISTS (SELECT 1 FROM public.bundle_promotions b WHERE b.is_active AND b.reward_service_id = plan.id)
      THEN RAISE EXCEPTION 'Estas promociones requieren verificación manual'; END IF;

    base_days := public.plan_type_days(plan.plan_type, plan.duration_days);
    days := coalesce((entry->>'days')::integer, base_days);
    IF base_days IS NULL OR base_days <= 0 OR days IS NULL OR (days <> base_days AND days NOT IN (15, 30, 90, 180, 365, 540))
      OR (renewal_id IS NULL AND days < base_days) THEN RAISE EXCEPTION 'Duración inválida'; END IF;
    price_variant := CASE WHEN days <> base_days THEN public.renewal_plan_variant(plan.id, days) END;
    SELECT * INTO STRICT priced_plan FROM public.services WHERE id = coalesce(price_variant, plan.id);
    price := priced_plan.price;
    IF public.has_role(buyer, 'reseller') THEN
      SELECT custom_price, discount_percent INTO override FROM (
        SELECT r.custom_price, r.discount_percent, 0 AS priority FROM public.reseller_prices r
          WHERE r.reseller_id = buyer AND r.service_id = priced_plan.id
        UNION ALL
        SELECT d.custom_price, d.discount_percent, 1 FROM public.reseller_price_defaults d WHERE d.service_id = priced_plan.id
      ) options WHERE custom_price IS NOT NULL OR discount_percent IS NOT NULL ORDER BY priority LIMIT 1;
      price := coalesce(override.custom_price,
        coalesce(priced_plan.promo_regular_price, priced_plan.price) * (1 - coalesce(override.discount_percent, 0) / 100));
      IF priced_plan.promo_regular_price IS NOT NULL THEN price := least(price, priced_plan.price); END IF;
    END IF;
    IF price_variant IS NULL THEN price := price * days / base_days; END IF;
    price := round(price, 2);
    IF price IS NULL OR price <= 0 THEN RAISE EXCEPTION 'Precio inválido'; END IF;

    components := '[]'::jsonb;
    IF plan.category = 'Combos' THEN
      IF renewal_id IS NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.combo_items WHERE combo_service_id = plan.id)
          OR EXISTS (SELECT 1 FROM public.combo_items ci LEFT JOIN public.services part ON part.id = ci.included_service_id
            WHERE ci.combo_service_id = plan.id AND (part.id IS NULL OR part.requires_password OR part.requires_email
              OR part.manual_out_of_stock OR part.category = 'Combos'))
          THEN RAISE EXCEPTION 'El combo requiere entrega manual'; END IF;
        SELECT jsonb_agg(jsonb_build_array(part.id, part.name, ci.sort_order) ORDER BY ci.sort_order, ci.id)
          INTO components FROM public.combo_items ci JOIN public.services part ON part.id = ci.included_service_id
          WHERE ci.combo_service_id = plan.id;
      ELSE
        SELECT coalesce(jsonb_agg(jsonb_build_array(ci.id, ci.service_id, ci.service_name) ORDER BY ci.id), '[]'::jsonb)
          INTO components FROM public.combo_subscription_items ci WHERE ci.subscription_id = sub.id;
      END IF;
    END IF;
    FOR unit IN 1..quantity
    LOOP
      prepared_sub_id := coalesce(renewal_id, gen_random_uuid());
      subscriptions := array_append(subscriptions, prepared_sub_id);
      lines := lines || jsonb_build_array(jsonb_build_object(
        'subscription_id', prepared_sub_id, 'service_id', plan.id, 'renewal', renewal_id IS NOT NULL, 'days', days,
        'base_expiry', CASE WHEN renewal_id IS NOT NULL THEN sub.next_renewal END,
        'base_days', base_days, 'amount', price, 'renewal_service_id', CASE WHEN renewal_id IS NOT NULL THEN price_variant END,
        'components', components
      ));
      total := total + price;
    END LOOP;
  END LOOP;
  IF total IS DISTINCT FROM p_total OR total > 100000 THEN
    RAISE EXCEPTION 'El precio del servidor difiere del carrito. Actualiza el carrito o envía un comprobante.';
  END IF;

  INSERT INTO public.binance_payments (id, user_id, merchant_trade_no, amount, currency, status, subscription_ids, delivery_lines, delivery_status)
  VALUES (p_id, buyer, replace(p_id::text, '-', ''), total, 'USDT', 'pending', subscriptions, lines, 'pending')
  RETURNING * INTO payment;
  RETURN payment;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prepare_binance_checkout(uuid,jsonb,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_binance_checkout(uuid,jsonb,numeric) TO authenticated;

CREATE FUNCTION private.release_ended_provider_profiles()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status IN ('expired', 'cancelled', 'rejected') AND OLD.status IS DISTINCT FROM NEW.status THEN
    UPDATE public.combo_subscription_items ci
      SET provider_account_id = NULL, credential_email = NULL, credential_password = NULL,
          profile_pin = NULL, status = NEW.status
      WHERE ci.id IN (SELECT pp.combo_item_id FROM public.provider_profiles pp WHERE pp.subscription_id = NEW.id);
    UPDATE public.provider_profiles SET subscription_id = NULL, combo_item_id = NULL
      WHERE subscription_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.release_ended_provider_profiles() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER release_ended_provider_profiles AFTER UPDATE OF status ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION private.release_ended_provider_profiles();

CREATE FUNCTION private.clear_ended_subscription_access()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status IN ('expired', 'cancelled', 'rejected') AND OLD.status IS DISTINCT FROM NEW.status
    AND EXISTS (SELECT 1 FROM public.provider_profiles pp WHERE pp.subscription_id = NEW.id AND pp.combo_item_id IS NULL)
  THEN
    NEW.provider_account_id := NULL;
    NEW.credential_email := NULL;
    NEW.credential_password := NULL;
    NEW.profile_pin := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.clear_ended_subscription_access() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER zz_clear_ended_subscription_access BEFORE UPDATE OF status ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION private.clear_ended_subscription_access();

CREATE FUNCTION private.release_removed_combo_profile()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.provider_profiles SET subscription_id = NULL, combo_item_id = NULL
  WHERE combo_item_id = OLD.id;
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.release_removed_combo_profile() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER release_removed_combo_profile BEFORE DELETE ON public.combo_subscription_items
  FOR EACH ROW EXECUTE FUNCTION private.release_removed_combo_profile();

CREATE FUNCTION public.admin_pending_automatic_deliveries()
RETURNS TABLE(payment_id uuid, paid_at timestamptz, amount numeric, currency text, delivery_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id, p.paid_at, p.amount, p.currency, p.delivery_status
  FROM public.binance_payments p
  WHERE public.has_role(auth.uid(), 'admin') AND p.status = 'paid'
    AND p.delivery_lines IS NOT NULL AND p.delivery_status IN ('pending', 'manual')
  ORDER BY p.paid_at, p.id
  LIMIT 100;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_pending_automatic_deliveries() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_pending_automatic_deliveries() TO authenticated;

CREATE FUNCTION public.admin_automatic_stock_counts()
RETURNS TABLE(account_id uuid, available bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT pp.provider_account_id, count(stock.profile_id)
  FROM public.provider_profiles pp
  LEFT JOIN private.automatic_profile_stock() stock ON stock.profile_id = pp.id
  WHERE public.has_role(auth.uid(), 'admin')
  GROUP BY pp.provider_account_id;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_automatic_stock_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_automatic_stock_counts() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_provider_profiles(p_account uuid)
RETURNS TABLE(id uuid, slot integer, name text, has_pin boolean, status text, subscription_code text, available boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT pp.id, pp.slot, pp.name, pp.encrypted_pin IS NOT NULL,
    CASE WHEN pp.blocked THEN 'blocked' WHEN pp.subscription_id IS NOT NULL THEN 'assigned' ELSE 'available' END,
    coalesce(s.subscription_code, s.id::text), stock.profile_id IS NOT NULL
  FROM public.provider_profiles pp
  LEFT JOIN public.subscriptions s ON s.id = pp.subscription_id
  LEFT JOIN private.automatic_profile_stock() stock ON stock.profile_id = pp.id
  WHERE pp.provider_account_id = p_account AND public.has_role(auth.uid(), 'admin')
  ORDER BY pp.slot;
$$;
