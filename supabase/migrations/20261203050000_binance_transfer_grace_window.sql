-- Accept Binance Pay ID transfers listed up to 10 minutes after the 5-minute window.
-- The buyer may send at the last second and Binance may list it late.
CREATE OR REPLACE FUNCTION public.check_read_only_binance_payment(
  p_payment_id uuid, p_transfers jsonb, p_checked_through timestamptz,
  p_reference text DEFAULT NULL, p_cancel boolean DEFAULT false
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  payment public.binance_payments%ROWTYPE;
  candidates jsonb;
  movement jsonb;
  matched integer;
  delivery text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('binance transfer reconciliation', 0));
  SELECT * INTO STRICT payment FROM public.binance_payments
  WHERE id = p_payment_id AND payment_channel = 'transfer' FOR UPDATE;
  IF payment.transfer_cancelled_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'cancelled');
  END IF;
  IF payment.status <> 'pending' THEN
    RETURN jsonb_build_object('status', payment.status, 'delivery', payment.delivery_status);
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(candidate)), '[]') INTO candidates FROM (
    SELECT DISTINCT t.transaction_id, t.order_id, t.transferred_at
    FROM jsonb_to_recordset(p_transfers) AS t(transaction_id text, order_id text, recipient text,
      amount numeric, currency text, transferred_at timestamptz)
    WHERE t.recipient = payment.recipient_pay_id AND t.currency = 'USDT' AND payment.currency = 'USDT' AND t.amount = payment.amount
      -- Binance can list a transfer sent at the last second a few minutes late.
      AND t.transferred_at BETWEEN payment.created_at AND payment.transfer_expires_at + interval '10 minutes'
      AND nullif(t.transaction_id, '') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM private.binance_consumed_identifiers used
        WHERE (used.kind = 'transaction' AND used.identifier = t.transaction_id)
           OR (used.kind = 'order' AND used.identifier = t.order_id)
      )
  ) candidate;

  IF p_cancel THEN
    IF jsonb_array_length(candidates) > 0 THEN
      RETURN jsonb_build_object('status', 'pending', 'verificationIssue', 'payment_detected');
    END IF;
    -- A cancellation uses a successful history query through the time of the request.
    IF p_checked_through IS NULL OR p_checked_through < payment.created_at THEN
      RAISE EXCEPTION 'No se pudo consultar el historial del pago';
    END IF;
    UPDATE public.binance_payments SET status = 'expired', transfer_cancelled_at = clock_timestamp()
    WHERE id = payment.id;
    RETURN jsonb_build_object('status', 'cancelled');
  END IF;

  IF p_reference IS NOT NULL THEN
    IF payment.transfer_state NOT IN ('ambiguous', 'used') THEN
      RETURN jsonb_build_object('status', 'pending', 'verificationIssue', 'reference_not_needed');
    END IF;
    IF EXISTS (SELECT 1 FROM private.binance_consumed_identifiers WHERE identifier = p_reference) THEN
      RETURN jsonb_build_object('status', 'pending', 'verificationIssue', 'reference_used', 'transferState', 'used');
    END IF;
    SELECT count(*), jsonb_agg(value)->0 INTO matched, movement
    FROM jsonb_array_elements(candidates) WHERE p_reference IN (value->>'order_id', value->>'transaction_id');
    IF matched <> 1 THEN
      RETURN jsonb_build_object('status', 'pending', 'verificationIssue', 'reference_required', 'transferState', 'ambiguous');
    END IF;
  ELSE
    matched := jsonb_array_length(candidates);
    movement := candidates->0;
    IF matched > 1 OR (matched = 1 AND EXISTS (
      SELECT 1 FROM public.binance_payments other WHERE other.id <> payment.id
        AND other.payment_channel = 'transfer'
        AND other.recipient_pay_id = payment.recipient_pay_id AND other.amount = payment.amount
        AND (other.status = 'pending' OR other.transfer_cancelled_at IS NOT NULL)
        -- A late-reported transfer from before cancellation may belong to that order.
        AND (movement->>'transferred_at')::timestamptz BETWEEN other.created_at
          AND least(other.transfer_expires_at + interval '10 minutes', other.transfer_cancelled_at)
    )) THEN
      UPDATE public.binance_payments SET transfer_state = 'ambiguous', read_only_reference_required = true
      WHERE id = payment.id;
      RETURN jsonb_build_object('status', 'pending', 'verificationIssue', 'reference_required', 'transferState', 'ambiguous');
    END IF;
    IF matched = 0 THEN
      IF p_checked_through >= payment.transfer_expires_at + interval '11 minutes'
        AND payment.transfer_state = 'pending' THEN
        UPDATE public.binance_payments SET status = 'expired' WHERE id = payment.id;
        RETURN jsonb_build_object('status', 'expired');
      END IF;
      RETURN jsonb_build_object('status', 'pending');
    END IF;
  END IF;

  UPDATE public.binance_payments SET status = 'paid', paid_at = now(), transfer_state = 'matched',
    binance_order_id = movement->>'order_id', binance_transaction_id = movement->>'transaction_id',
    transferred_at = (movement->>'transferred_at')::timestamptz WHERE id = payment.id;
  delivery := private.deliver_binance_profiles(payment.id);
  RETURN jsonb_build_object('status', 'paid', 'delivery', delivery);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('status', 'pending', 'verificationIssue', 'reference_used');
END;
$$;
NOTIFY pgrst, 'reload schema';
