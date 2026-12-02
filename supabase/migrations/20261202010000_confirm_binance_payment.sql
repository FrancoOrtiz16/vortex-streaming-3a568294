CREATE FUNCTION public.confirm_binance_payment(p_payment_id uuid, p_remote jsonb)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  payment public.binance_payments%ROWTYPE;
BEGIN
  SELECT * INTO STRICT payment FROM public.binance_payments
  WHERE id = p_payment_id FOR UPDATE;
  IF payment.status = 'paid' THEN
    RETURN false;
  END IF;
  IF p_remote->>'status' IS DISTINCT FROM 'PAID'
    OR p_remote->>'merchantTradeNo' IS DISTINCT FROM payment.merchant_trade_no
    OR coalesce(p_remote->>'orderAmount', p_remote->>'totalFee')::numeric IS DISTINCT FROM payment.amount
    OR p_remote->>'currency' IS DISTINCT FROM payment.currency
    OR nullif(p_remote->>'transactionId', '') IS NULL THEN
    RAISE EXCEPTION 'La respuesta de Binance no coincide con el pago';
  END IF;

  UPDATE public.binance_payments
  SET status = 'paid', paid_at = now(), raw = p_remote
  WHERE id = payment.id;
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirm_binance_payment(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_binance_payment(uuid,jsonb) TO service_role;
