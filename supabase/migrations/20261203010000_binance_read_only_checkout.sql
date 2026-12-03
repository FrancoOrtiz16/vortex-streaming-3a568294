ALTER TABLE public.binance_payments
  ADD COLUMN read_only_reference_required boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.reserve_read_only_binance_checkout(p_id uuid, p_lines jsonb, p_total numeric, p_pay_id text, p_buyer uuid)
RETURNS public.binance_payments LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  original_subject text := current_setting('request.jwt.claim.sub', true);
  payment public.binance_payments%ROWTYPE;
BEGIN
  IF p_buyer IS NULL OR coalesce(p_pay_id, '') !~ '^[0-9]{5,20}$' THEN
    RAISE EXCEPTION 'Destinatario de Binance Pay inválido';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('binance transfer reconciliation', 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('merchant checkout:' || p_buyer, 0));
  SELECT * INTO payment FROM public.binance_payments WHERE id = p_id AND user_id = p_buyer;
  IF FOUND THEN
    IF payment.payment_channel <> 'transfer' OR payment.recipient_pay_id IS DISTINCT FROM p_pay_id THEN
      RAISE EXCEPTION 'La orden ya tiene otro método de pago';
    END IF;
    RETURN payment;
  END IF;
  -- Authenticated ownership has already been checked by the server.
  PERFORM set_config('request.jwt.claim.sub', p_buyer::text, true);
  SELECT * INTO payment FROM public.prepare_binance_checkout(p_id, p_lines, p_total);
  PERFORM set_config('request.jwt.claim.sub', coalesce(original_subject, ''), true);
  UPDATE public.binance_payments SET payment_channel = 'transfer', recipient_pay_id = p_pay_id,
    transfer_expires_at = created_at + interval '5 minutes', transfer_state = 'pending',
    read_only_reference_required = EXISTS (
      SELECT 1 FROM public.binance_payments other
      WHERE other.id <> payment.id AND other.payment_channel = 'transfer'
        AND other.status = 'pending' AND other.recipient_pay_id = p_pay_id
        AND other.amount = payment.amount AND other.currency = 'USDT'
        AND other.transfer_expires_at > payment.created_at
    )
    WHERE id = payment.id RETURNING * INTO payment;
  RETURN payment;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reserve_read_only_binance_checkout(uuid,jsonb,numeric,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_read_only_binance_checkout(uuid,jsonb,numeric,text,uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public.prepare_binance_transfer(uuid,jsonb,numeric,text) FROM authenticated;

CREATE FUNCTION public.check_read_only_binance_payment(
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
  IF payment.status <> 'pending' THEN
    RETURN jsonb_build_object('status', payment.status, 'delivery', payment.delivery_status);
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(candidate)), '[]') INTO candidates FROM (
    SELECT DISTINCT t.transaction_id, t.order_id, t.transferred_at
    FROM jsonb_to_recordset(p_transfers) AS t(transaction_id text, order_id text, recipient text,
      amount numeric, currency text, transferred_at timestamptz)
    WHERE t.recipient = payment.recipient_pay_id AND t.currency = 'USDT' AND payment.currency = 'USDT' AND t.amount = payment.amount
      AND t.transferred_at BETWEEN payment.created_at AND payment.transfer_expires_at + interval '30 seconds'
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
    -- The complete payable window must be included in the observed history.
    IF p_checked_through < payment.transfer_expires_at + interval '1 minute' THEN
      RETURN jsonb_build_object('status', 'pending', 'verificationIssue', 'window_open');
    END IF;
    UPDATE public.binance_payments SET status = 'expired' WHERE id = payment.id;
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
        AND other.status = 'pending' AND other.payment_channel = 'transfer'
        AND other.recipient_pay_id = payment.recipient_pay_id AND other.amount = payment.amount
        AND (movement->>'transferred_at')::timestamptz
          BETWEEN other.created_at AND other.transfer_expires_at + interval '30 seconds'
    )) THEN
      UPDATE public.binance_payments SET transfer_state = 'ambiguous', read_only_reference_required = true
      WHERE id = payment.id;
      RETURN jsonb_build_object('status', 'pending', 'verificationIssue', 'reference_required', 'transferState', 'ambiguous');
    END IF;
    IF matched = 0 THEN
      IF p_checked_through >= payment.transfer_expires_at + interval '1 minute'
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
REVOKE EXECUTE ON FUNCTION public.check_read_only_binance_payment(uuid,jsonb,timestamptz,text,boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_read_only_binance_payment(uuid,jsonb,timestamptz,text,boolean)
  TO service_role;
DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'binance-pay-reconcile';
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
