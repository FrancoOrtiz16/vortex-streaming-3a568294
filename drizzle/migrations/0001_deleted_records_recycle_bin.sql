CREATE TABLE public.deleted_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name text NOT NULL,
  record_id text,
  record jsonb NOT NULL,
  user_id uuid,
  label text,
  client_name text,
  client_phone text,
  deleted_by uuid,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  restored_at timestamptz,
  restored_by uuid
);

CREATE INDEX deleted_records_deleted_at_idx ON public.deleted_records (deleted_at DESC);
CREATE INDEX deleted_records_table_idx ON public.deleted_records (table_name, deleted_at DESC);
CREATE INDEX deleted_records_user_idx ON public.deleted_records (user_id);

GRANT SELECT ON public.deleted_records TO authenticated;
GRANT ALL ON public.deleted_records TO service_role;

ALTER TABLE public.deleted_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view deleted records"
ON public.deleted_records
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

COMMENT ON TABLE public.deleted_records IS 'Papelera: copia completa de cada fila borrada en tablas importantes (la llenan triggers AFTER DELETE).';

-- Copia la fila borrada completa antes de que se pierda.
CREATE OR REPLACE FUNCTION public.archive_deleted_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r jsonb := to_jsonb(OLD);
  v_user uuid;
BEGIN
  IF TG_TABLE_NAME IN ('subscriptions', 'orders', 'payment_history', 'gaming_topup_orders', 'profiles', 'user_roles') THEN
    v_user := OLD.user_id;
  ELSIF TG_TABLE_NAME = 'combo_subscription_items' THEN
    SELECT s.user_id INTO v_user FROM public.subscriptions s WHERE s.id = OLD.subscription_id;
  END IF;

  INSERT INTO public.deleted_records (table_name, record_id, record, user_id, label, client_name, client_phone, deleted_by)
  VALUES (
    TG_TABLE_NAME,
    r->>'id',
    r,
    v_user,
    COALESCE(
      r->>'service_name', r->>'product_name', r->>'package_name', r->>'game_name',
      r->>'name', r->>'code', r->>'method_name', r->>'role', r->>'email', r->>'customer_email'
    ),
    COALESCE(NULLIF(r->>'profile_name', ''), NULLIF(r->>'display_name', '')),
    COALESCE(NULLIF(r->>'client_phone', ''), NULLIF(r->>'phone', ''), NULLIF(r->>'profile_phone', ''), NULLIF(r->>'contact_phone', '')),
    auth.uid()
  );

  RETURN OLD;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.archive_deleted_row() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER archive_deleted_subscriptions AFTER DELETE ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_combo_subscription_items AFTER DELETE ON public.combo_subscription_items FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_profiles AFTER DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_orders AFTER DELETE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_payment_history AFTER DELETE ON public.payment_history FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_provider_accounts AFTER DELETE ON public.provider_accounts FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_gaming_topup_orders AFTER DELETE ON public.gaming_topup_orders FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_services AFTER DELETE ON public.services FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_gaming_products AFTER DELETE ON public.gaming_products FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_promo_codes AFTER DELETE ON public.promo_codes FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_providers AFTER DELETE ON public.providers FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_provider_costs AFTER DELETE ON public.provider_costs FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_payment_methods AFTER DELETE ON public.payment_methods FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();
CREATE TRIGGER archive_deleted_user_roles AFTER DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();

-- Restaurar desde la papelera (solo admin). Soporta suscripciones, servicios
-- de combos y cuentas de stock; el resto queda solo para consulta porque sus
-- triggers de inserción (validación de montos, avisos push) no deben volver
-- a dispararse con datos viejos.
CREATE OR REPLACE FUNCTION public.admin_restore_deleted_record(p_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  d public.deleted_records%ROWTYPE;
  r jsonb;
  v_id uuid;
  v_req text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  SELECT * INTO d FROM public.deleted_records WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro no encontrado en la papelera';
  END IF;
  IF d.restored_at IS NOT NULL THEN
    RAISE EXCEPTION 'Este registro ya fue restaurado';
  END IF;

  r := d.record;
  v_id := (r->>'id')::uuid;

  IF d.table_name = 'subscriptions' THEN
    IF EXISTS (SELECT 1 FROM public.subscriptions WHERE id = v_id) THEN
      RAISE EXCEPTION 'Esta suscripción ya existe';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = (r->>'user_id')::uuid) THEN
      RAISE EXCEPTION 'La cuenta del cliente o reseller ya no existe; no se puede restaurar esta suscripción';
    END IF;
    IF r->>'service_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.services WHERE id = (r->>'service_id')::uuid) THEN
      r := r || jsonb_build_object('service_id', NULL);
    END IF;
    IF r->>'provider_account_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.provider_accounts WHERE id = (r->>'provider_account_id')::uuid) THEN
      r := r || jsonb_build_object('provider_account_id', NULL);
    END IF;
    IF r->>'promo_code_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.promo_codes WHERE id = (r->>'promo_code_id')::uuid) THEN
      r := r || jsonb_build_object('promo_code_id', NULL);
    END IF;

    -- requested_password ya estaba cifrada: se inserta vacía y se repone
    -- tal cual para que el trigger de inserción no la cifre dos veces.
    v_req := r->>'requested_password';
    r := r || jsonb_build_object('requested_password', NULL);

    INSERT INTO public.subscriptions SELECT * FROM jsonb_populate_record(NULL::public.subscriptions, r);

    IF v_req IS NOT NULL THEN
      UPDATE public.subscriptions SET requested_password = v_req WHERE id = v_id;
    END IF;

    -- Restaurar no es una venta nueva: no contar como entrega.
    DELETE FROM public.delivered_orders_log
    WHERE ref_id = v_id AND kind LIKE 'streaming%' AND delivered_at >= now();

  ELSIF d.table_name = 'combo_subscription_items' THEN
    IF EXISTS (SELECT 1 FROM public.combo_subscription_items WHERE id = v_id) THEN
      RAISE EXCEPTION 'Este servicio del combo ya existe';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.subscriptions WHERE id = (r->>'subscription_id')::uuid) THEN
      RAISE EXCEPTION 'Primero restaura la suscripción del combo';
    END IF;
    IF r->>'service_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.services WHERE id = (r->>'service_id')::uuid) THEN
      r := r || jsonb_build_object('service_id', NULL);
    END IF;
    IF r->>'provider_account_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.provider_accounts WHERE id = (r->>'provider_account_id')::uuid) THEN
      r := r || jsonb_build_object('provider_account_id', NULL);
    END IF;
    INSERT INTO public.combo_subscription_items SELECT * FROM jsonb_populate_record(NULL::public.combo_subscription_items, r);

  ELSIF d.table_name = 'provider_accounts' THEN
    IF EXISTS (SELECT 1 FROM public.provider_accounts WHERE id = v_id) THEN
      RAISE EXCEPTION 'Esta cuenta de stock ya existe';
    END IF;
    IF r->>'parent_account_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.provider_accounts WHERE id = (r->>'parent_account_id')::uuid) THEN
      r := r || jsonb_build_object('parent_account_id', NULL);
    END IF;
    INSERT INTO public.provider_accounts SELECT * FROM jsonb_populate_record(NULL::public.provider_accounts, r);

  ELSE
    RAISE EXCEPTION 'Este tipo de registro solo se puede consultar, no restaurar';
  END IF;

  UPDATE public.deleted_records
  SET restored_at = now(), restored_by = auth.uid()
  WHERE id = p_id;

  RETURN d.table_name;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_restore_deleted_record(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_restore_deleted_record(uuid) TO authenticated;