CREATE TRIGGER validate_payment_amount BEFORE INSERT OR UPDATE ON public.payment_history
FOR EACH ROW EXECUTE FUNCTION public.validate_payment_amount();

SELECT set_config('fixture.uid','00000000-0000-0000-0000-000000000001', false);
SELECT public.admin_set_ves_rate_promotion(800, now() + interval '1 hour');
SELECT set_config('fixture.uid','00000000-0000-0000-0000-000000000002', false);

DO $$
DECLARE
  quote record;
  order_id uuid := '40000000-0000-0000-0000-000000000001';
  purchase uuid := '20000000-0000-0000-0000-000000000001';
  renewal uuid := '20000000-0000-0000-0000-000000000002';
  buyer uuid := auth.uid();
  metadata text := '{"ves_method_id":"30000000-0000-0000-0000-000000000001","exchange_rate":1}';
BEGIN
  BEGIN
    PERFORM public.admin_set_ves_rate_promotion(500, now() + interval '1 hour');
    RAISE EXCEPTION 'Non-admin saved a promotion';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  SELECT * INTO quote FROM public.create_ves_checkout_quote();
  IF quote.regular_rate <> 1000 OR quote.purchase_rate <> 800 THEN RAISE EXCEPTION 'Wrong quote rates'; END IF;

  UPDATE public.app_settings SET value = '{"rate":800,"ends_at":"2020-01-01T00:00:00Z"}' WHERE key = 'usd_ves_rate_promotion';
  IF EXISTS (SELECT 1 FROM public.get_ves_checkout_rates() WHERE purchase_rate <> 1000 OR promotion_ends_at IS NOT NULL)
    THEN RAISE EXCEPTION 'An expired promotion was offered'; END IF;

  INSERT INTO public.orders VALUES (order_id, buyer, 'Canva x1, Netflix (Renovación) x1', quote.id);
  INSERT INTO public.payment_history (id, user_id, subscription_id, receipt_url, method, notes, amount, status, is_renewal, ves_checkout_order_id) VALUES
    ('50000000-0000-0000-0000-000000000001', buyer, purchase, 'receipt', 'Banco principal', metadata, 8000, 'pending_approval', false, order_id),
    ('50000000-0000-0000-0000-000000000002', buyer, renewal, 'receipt', 'Banco principal', metadata, 10000, 'pending_approval', true, order_id);
  INSERT INTO public.payment_history (id, user_id, gaming_order_id, receipt_url, method, notes, amount, status, ves_checkout_order_id) VALUES
    ('50000000-0000-0000-0000-000000000003', buyer, '20000000-0000-0000-0000-000000000011', 'receipt', 'Banco principal',
     metadata, 8000, 'pending_approval', order_id);

  IF NOT EXISTS (SELECT 1 FROM public.payment_history WHERE subscription_id = purchase
    AND notes::jsonb->>'exchange_rate' = '800' AND private.streaming_payment_usd(amount, notes) = 8)
    OR NOT EXISTS (SELECT 1 FROM public.payment_history WHERE subscription_id = renewal
    AND notes::jsonb->>'exchange_rate' = '1000' AND private.streaming_payment_usd(amount, notes) = 10)
  THEN RAISE EXCEPTION 'Mixed checkout failed to preserve the separate rates or actual USD revenue'; END IF;

  BEGIN
    INSERT INTO public.payment_history (id, user_id, subscription_id, receipt_url, method, notes, amount, status, is_renewal, ves_checkout_order_id)
    VALUES (gen_random_uuid(), buyer, renewal, 'receipt', 'Banco principal', metadata, 8000, 'pending_approval', true, order_id);
    RAISE EXCEPTION 'Incorrect renewal rate allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'El monto del pago no coincide con el precio del catálogo' THEN RAISE; END IF;
  END;

  UPDATE public.ves_checkout_quotes SET expires_at = now() - interval '1 minute' WHERE id = quote.id;
  BEGIN
    INSERT INTO public.orders VALUES (gen_random_uuid(), buyer, 'Canva x1', quote.id);
    RAISE EXCEPTION 'Expired quote allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'La cotización del pago venció o no corresponde a este pedido' THEN RAISE; END IF;
  END;

  PERFORM set_config('fixture.uid','00000000-0000-0000-0000-000000000001', false);
  INSERT INTO public.payment_history (id, user_id, subscription_id, notes, amount, status, is_renewal)
  VALUES (gen_random_uuid(), buyer, purchase, '{"source":"approvePayment"}', 10, 'approved', false);
  IF (SELECT count(*) FROM public.payment_history WHERE subscription_id = purchase) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.payment_history WHERE subscription_id = purchase AND amount = 8000 AND status = 'approved')
  THEN RAISE EXCEPTION 'Approval replaced the original VES receipt'; END IF;
END $$;
