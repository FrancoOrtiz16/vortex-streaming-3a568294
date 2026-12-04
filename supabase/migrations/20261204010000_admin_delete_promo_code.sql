BEGIN;

ALTER TABLE public.promo_codes
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.promo_codes
  DROP CONSTRAINT IF EXISTS promo_codes_deleted_inactive,
  ADD CONSTRAINT promo_codes_deleted_inactive CHECK (deleted_at IS NULL OR NOT is_active);

CREATE OR REPLACE FUNCTION public.prevent_deleted_promo_code_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Este código promocional ya fue eliminado' USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS prevent_deleted_promo_code_update ON public.promo_codes;
CREATE TRIGGER prevent_deleted_promo_code_update
  BEFORE UPDATE ON public.promo_codes
  FOR EACH ROW WHEN (OLD.deleted_at IS NOT NULL)
  EXECUTE FUNCTION public.prevent_deleted_promo_code_update();
REVOKE EXECUTE ON FUNCTION public.prevent_deleted_promo_code_update() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_promo_code(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_code public.promo_codes%ROWTYPE;
BEGIN
  IF v_admin IS NULL OR NOT coalesce(public.has_role(v_admin, 'admin'), false) THEN
    RAISE EXCEPTION 'Solo un administrador puede eliminar códigos promocionales' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    RAISE EXCEPTION 'Identificador de código inválido' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_code FROM public.promo_codes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_code.deleted_at IS NOT NULL THEN
    RETURN;
  END IF;

  IF v_code.uses_count = 0
    AND NOT EXISTS (SELECT 1 FROM public.promo_code_redemptions WHERE promo_code_id = p_id)
    AND NOT EXISTS (SELECT 1 FROM public.orders WHERE promo_code_id = p_id)
    AND NOT EXISTS (SELECT 1 FROM public.subscriptions WHERE promo_code_id = p_id)
    AND NOT EXISTS (SELECT 1 FROM public.payment_history WHERE promo_code_id = p_id)
    AND NOT EXISTS (SELECT 1 FROM public.gaming_topup_orders WHERE promo_code_id = p_id)
  THEN
    BEGIN
      -- El trigger existente registra el borrado en la papelera.
      DELETE FROM public.promo_codes WHERE id = p_id;
      RETURN;
    EXCEPTION WHEN foreign_key_violation THEN
      -- Si otra tabla referencia el código, conserva la fila para el historial.
      NULL;
    END;
  END IF;

  UPDATE public.promo_codes SET is_active = false, deleted_at = now() WHERE id = p_id;

  INSERT INTO public.deleted_records (table_name, record_id, record, user_id, label, deleted_by)
  VALUES ('promo_codes', p_id::text, to_jsonb(v_code), v_code.owner_user_id, v_code.code, v_admin);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_promo_code(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_promo_code(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
