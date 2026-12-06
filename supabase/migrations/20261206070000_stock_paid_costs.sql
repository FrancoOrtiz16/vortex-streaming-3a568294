BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE public.stock_purchase_cost_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cost_id uuid NOT NULL,
  provider_account_id uuid,
  inventory_profile_id uuid,
  provider_id uuid,
  provider_name text,
  amount numeric NOT NULL,
  currency text NOT NULL,
  usd_rate numeric NOT NULL,
  units integer NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_purchase_cost_history_cost_idx ON public.stock_purchase_cost_history(cost_id, recorded_at DESC);
ALTER TABLE public.stock_purchase_cost_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stock_purchase_cost_history FROM PUBLIC, anon, authenticated;
CREATE TRIGGER archive_stock_purchase_cost_history AFTER DELETE ON public.stock_purchase_cost_history
FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();

CREATE OR REPLACE FUNCTION private.protect_stock_purchase_cost()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.purchase_amount IS NOT NULL AND
    ROW(OLD.purchase_amount, OLD.purchase_currency, OLD.purchase_usd_rate, OLD.purchase_provider)
    IS NOT DISTINCT FROM ROW(NEW.purchase_amount, NEW.purchase_currency, NEW.purchase_usd_rate, NEW.purchase_provider)
  THEN
    NEW.cost_per_account := round(OLD.purchase_amount * coalesce(OLD.purchase_usd_rate, 1), 6);
    NEW.profiles_per_account := OLD.profiles_per_account;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.record_stock_purchase_cost()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF ROW(OLD.purchase_amount, OLD.purchase_currency, OLD.purchase_usd_rate, OLD.purchase_provider)
      IS NOT DISTINCT FROM ROW(NEW.purchase_amount, NEW.purchase_currency, NEW.purchase_usd_rate, NEW.purchase_provider)
    THEN RETURN NEW; END IF;
    IF OLD.purchase_amount IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.stock_purchase_cost_history h WHERE h.cost_id = OLD.id
    ) THEN
      INSERT INTO public.stock_purchase_cost_history (cost_id, provider_account_id, inventory_profile_id,
        provider_id, provider_name, amount, currency, usd_rate, units, recorded_at)
      VALUES (OLD.id, coalesce(OLD.provider_account_id, (
        SELECT p.provider_account_id FROM public.provider_profiles p WHERE p.id = OLD.inventory_profile_id
      )), OLD.inventory_profile_id, OLD.provider_id, OLD.purchase_provider,
        OLD.purchase_amount, coalesce(OLD.purchase_currency, 'USD'), coalesce(OLD.purchase_usd_rate, 1),
        OLD.profiles_per_account, coalesce(OLD.updated_at, OLD.created_at, now()));
    END IF;
  END IF;

  IF NEW.purchase_amount IS NOT NULL THEN
    INSERT INTO public.stock_purchase_cost_history (cost_id, provider_account_id, inventory_profile_id,
      provider_id, provider_name, amount, currency, usd_rate, units)
    VALUES (NEW.id, coalesce(NEW.provider_account_id, (
      SELECT p.provider_account_id FROM public.provider_profiles p WHERE p.id = NEW.inventory_profile_id
    )), NEW.inventory_profile_id, NEW.provider_id, NEW.purchase_provider,
      NEW.purchase_amount, coalesce(NEW.purchase_currency, 'USD'), coalesce(NEW.purchase_usd_rate, 1), NEW.profiles_per_account);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.protect_stock_purchase_cost(), private.record_stock_purchase_cost() FROM PUBLIC, anon, authenticated;

LOCK TABLE public.provider_costs IN SHARE ROW EXCLUSIVE MODE NOWAIT;
CREATE OR REPLACE TRIGGER protect_stock_purchase_cost BEFORE UPDATE ON public.provider_costs
FOR EACH ROW EXECUTE FUNCTION private.protect_stock_purchase_cost();
CREATE OR REPLACE TRIGGER record_stock_purchase_cost AFTER INSERT OR UPDATE ON public.provider_costs
FOR EACH ROW EXECUTE FUNCTION private.record_stock_purchase_cost();

CREATE OR REPLACE FUNCTION public.admin_stock_cost_reconciliation(p_offset integer DEFAULT 0)
RETURNS TABLE(issue text, service_name text, account_id uuid, cost_id uuid, paid_usd numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT report.issue, report.name, report.account_id, report.cost_id, report.paid
  FROM (
    SELECT 'stock_without_purchase'::text AS issue, pa.service_name AS name, pa.id AS account_id,
      NULL::uuid AS cost_id, NULL::numeric AS paid
    FROM public.provider_accounts pa
    WHERE pa.is_active AND NOT EXISTS (
      SELECT 1 FROM public.provider_costs pc
      WHERE pc.is_active AND pc.purchase_amount IS NOT NULL AND (
        pc.provider_account_id = pa.id OR EXISTS (
          SELECT 1 FROM public.provider_profiles pp
          WHERE pp.id = pc.inventory_profile_id AND pp.provider_account_id = pa.id
        )
      )
    )
    UNION ALL
    SELECT 'unlinked_cost', pc.service_name, NULL::uuid, pc.id, pc.cost_per_account
    FROM public.provider_costs pc
    WHERE pc.is_active AND pc.tipo = 'account' AND pc.provider_account_id IS NULL
    UNION ALL
    SELECT 'multiple_account_costs', pa.service_name, pa.id, NULL::uuid, NULL::numeric
    FROM public.provider_accounts pa JOIN public.provider_costs pc ON pc.provider_account_id = pa.id
    WHERE pc.is_active AND pc.tipo = 'account'
    GROUP BY pa.id, pa.service_name HAVING count(*) > 1
    UNION ALL
    SELECT 'stored_price_differs', pc.service_name, pc.provider_account_id, pc.id,
      pc.purchase_amount * coalesce(pc.purchase_usd_rate, 1)
    FROM public.provider_costs pc
    WHERE pc.is_active AND pc.purchase_amount IS NOT NULL
      AND abs(pc.cost_per_account - pc.purchase_amount * coalesce(pc.purchase_usd_rate, 1)) > 0.00001
  ) report
  ORDER BY report.issue, report.name, report.account_id, report.cost_id
  LIMIT 41 OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;

CREATE FUNCTION public.admin_stock_purchase_history(p_account uuid)
RETURNS TABLE(id uuid, recorded_at timestamptz, provider_name text, amount numeric, currency text, units integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT h.id, h.recorded_at, h.provider_name, h.amount, h.currency, h.units
  FROM public.stock_purchase_cost_history h
  WHERE h.provider_account_id = p_account AND public.has_role(auth.uid(), 'admin'::public.app_role)
  ORDER BY h.recorded_at DESC, h.id LIMIT 30;
$$;

REVOKE ALL ON FUNCTION public.admin_stock_purchase_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_stock_purchase_history(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_stock_cost_reconciliation(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_stock_cost_reconciliation(integer) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
