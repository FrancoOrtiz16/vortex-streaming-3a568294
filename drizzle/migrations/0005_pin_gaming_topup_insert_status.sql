CREATE OR REPLACE FUNCTION public.pin_gaming_topup_insert_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    NEW.status := 'pending_approval';
    NEW.delivered_at := NULL;
    NEW.delivered_by := NULL;
    NEW.admin_notes := NULL;
    NEW.gift_card_data := NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.pin_gaming_topup_insert_status() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS a_pin_gaming_topup_insert_status ON public.gaming_topup_orders;
CREATE TRIGGER a_pin_gaming_topup_insert_status BEFORE INSERT ON public.gaming_topup_orders
FOR EACH ROW EXECUTE FUNCTION public.pin_gaming_topup_insert_status();