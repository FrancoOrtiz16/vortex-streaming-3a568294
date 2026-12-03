ALTER TABLE public.binance_payments
  ADD COLUMN payment_channel text NOT NULL DEFAULT 'merchant' CHECK (payment_channel IN ('merchant', 'transfer')),
  ADD COLUMN recipient_pay_id text,
  ADD COLUMN transfer_expires_at timestamptz,
  ADD COLUMN transfer_state text CHECK (transfer_state IN ('pending', 'ambiguous', 'review', 'used', 'matched')),
  ADD COLUMN requested_binance_order_id text CHECK (requested_binance_order_id ~ '^[0-9]{18}$'),
  ADD COLUMN binance_order_id text CHECK (binance_order_id ~ '^[0-9]{18}$'),
  ADD COLUMN binance_transaction_id text,
  ADD COLUMN transferred_at timestamptz;

CREATE INDEX binance_pending_transfers ON public.binance_payments(created_at)
  WHERE payment_channel = 'transfer' AND status = 'pending';

-- Identifiers outlive a payment row. This also covers prior merchant payments.
CREATE TABLE private.binance_consumed_identifiers (
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('order', 'transaction')),
  identifier text NOT NULL,
  payment_id uuid NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, identifier)
);
REVOKE ALL ON private.binance_consumed_identifiers FROM PUBLIC, anon, authenticated;
CREATE TRIGGER archive_deleted_binance_consumed_identifiers AFTER DELETE ON private.binance_consumed_identifiers
  FOR EACH ROW EXECUTE FUNCTION public.archive_deleted_row();

INSERT INTO private.binance_consumed_identifiers(kind, identifier, payment_id, consumed_at)
SELECT v.kind, v.identifier, b.id, coalesce(b.paid_at, now())
FROM public.binance_payments b
CROSS JOIN LATERAL (VALUES ('order', CASE WHEN b.raw->>'orderId' ~ '^[0-9]{18}$' THEN b.raw->>'orderId' END),
  ('transaction', nullif(btrim(b.raw->>'transactionId'), ''))) v(kind, identifier)
WHERE b.status IN ('paid', 'completed') AND v.identifier IS NOT NULL
ORDER BY b.paid_at NULLS LAST, b.id
ON CONFLICT DO NOTHING;

CREATE FUNCTION private.protect_binance_settlement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  transaction_id text;
  order_identifier text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IN ('paid', 'completed') THEN
    IF (to_jsonb(NEW) - ARRAY['delivery_status', 'updated_at', 'notified_at', 'prepay_id', 'checkout_url', 'qr_content'])
      IS DISTINCT FROM
      (to_jsonb(OLD) - ARRAY['delivery_status', 'updated_at', 'notified_at', 'prepay_id', 'checkout_url', 'qr_content']) THEN
      RAISE EXCEPTION 'El histórico del pago confirmado es inmutable';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status IN ('paid', 'completed') THEN
    transaction_id := coalesce(NEW.binance_transaction_id, nullif(btrim(NEW.raw->>'transactionId'), ''));
    order_identifier := coalesce(NEW.binance_order_id,
      CASE WHEN NEW.raw->>'orderId' ~ '^[0-9]{18}$' THEN NEW.raw->>'orderId' END);
    IF transaction_id IS NOT NULL THEN
      INSERT INTO private.binance_consumed_identifiers(kind, identifier, payment_id)
      VALUES ('transaction', transaction_id, NEW.id);
    END IF;
    IF order_identifier IS NOT NULL THEN
      INSERT INTO private.binance_consumed_identifiers(kind, identifier, payment_id)
      VALUES ('order', order_identifier, NEW.id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.protect_binance_settlement() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER protect_binance_settlement BEFORE INSERT OR UPDATE ON public.binance_payments
  FOR EACH ROW EXECUTE FUNCTION private.protect_binance_settlement();

CREATE FUNCTION public.prepare_binance_transfer(p_id uuid, p_lines jsonb, p_total numeric, p_pay_id text)
RETURNS public.binance_payments LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  buyer uuid := auth.uid();
  payment public.binance_payments%ROWTYPE;
BEGIN
  IF buyer IS NULL OR coalesce(p_pay_id, '') !~ '^[0-9]{5,32}$' THEN
    RAISE EXCEPTION 'Destinatario de Binance Pay inválido';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('merchant checkout:' || buyer, 0));
  SELECT * INTO payment FROM public.binance_payments WHERE id = p_id AND user_id = buyer;
  IF FOUND THEN
    IF payment.payment_channel <> 'transfer' OR payment.recipient_pay_id IS DISTINCT FROM p_pay_id THEN
      RAISE EXCEPTION 'La orden ya tiene otro método de pago';
    END IF;
    RETURN payment;
  END IF;
  SELECT * INTO payment FROM public.prepare_binance_checkout(p_id, p_lines, p_total);
  UPDATE public.binance_payments SET payment_channel = 'transfer', recipient_pay_id = p_pay_id,
    transfer_expires_at = created_at + interval '15 minutes', transfer_state = 'pending'
    WHERE id = payment.id RETURNING * INTO payment;
  RETURN payment;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.prepare_binance_transfer(uuid,jsonb,numeric,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_binance_transfer(uuid,jsonb,numeric,text) TO authenticated;

-- The verified history snapshot is supplied only by the service-role worker.
-- A lock serializes matching decisions. The identifier registry also protects
-- against concurrent confirmation from the merchant webhook.
CREATE FUNCTION public.reconcile_binance_transfers(p_pay_id text, p_transfers jsonb, p_checked_through timestamptz)
RETURNS SETOF uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  payment public.binance_payments%ROWTYPE;
  movement jsonb;
  candidate_count integer;
  can_request_id boolean;
  competing boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('binance transfer reconciliation', 0));
  FOR payment IN
    SELECT * FROM public.binance_payments b WHERE b.payment_channel = 'transfer'
      AND b.recipient_pay_id = p_pay_id AND b.status = 'pending'
      AND b.created_at >= now() - interval '24 hours' AND b.created_at <= p_checked_through
    ORDER BY (b.requested_binance_order_id IS NOT NULL) DESC, b.created_at, b.id
    FOR UPDATE
  LOOP
    IF payment.requested_binance_order_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM private.binance_consumed_identifiers
      WHERE kind = 'order' AND identifier = payment.requested_binance_order_id
    ) THEN
      UPDATE public.binance_payments SET transfer_state = 'used', requested_binance_order_id = NULL WHERE id = payment.id;
      CONTINUE;
    END IF;

    WITH candidates AS (
      SELECT DISTINCT t.transaction_id, t.order_id, t.transferred_at
      FROM jsonb_to_recordset(p_transfers) AS t(transaction_id text, order_id text, recipient text,
        amount numeric, currency text, transferred_at timestamptz)
      WHERE t.currency = 'USDT' AND payment.currency = 'USDT' AND t.amount = payment.amount
        AND t.recipient = payment.recipient_pay_id
        AND t.transferred_at BETWEEN payment.created_at AND payment.transfer_expires_at + interval '5 minutes'
        AND t.transaction_id IS NOT NULL AND t.transaction_id <> ''
        AND (payment.requested_binance_order_id IS NULL OR t.order_id = payment.requested_binance_order_id)
        AND NOT EXISTS (SELECT 1 FROM private.binance_consumed_identifiers u
          WHERE (u.kind = 'transaction' AND u.identifier = t.transaction_id) OR (u.kind = 'order' AND u.identifier = t.order_id))
    )
    SELECT count(*), coalesce(bool_and(order_id IS NOT NULL), false), jsonb_agg(to_jsonb(candidates))->0
      INTO candidate_count, can_request_id, movement FROM candidates;

    IF candidate_count = 1 THEN
      -- One free credit still cannot be attributed if two orders match it.
      SELECT EXISTS (
        SELECT 1 FROM public.binance_payments other
        WHERE other.id <> payment.id AND other.status = 'pending' AND other.payment_channel = 'transfer'
          AND other.recipient_pay_id = p_pay_id AND other.currency = 'USDT' AND other.amount = payment.amount
          AND (movement->>'transferred_at')::timestamptz BETWEEN other.created_at AND other.transfer_expires_at + interval '5 minutes'
      ) INTO competing;
      IF NOT competing OR payment.requested_binance_order_id IS NOT NULL THEN
        BEGIN
          UPDATE public.binance_payments SET status = 'paid', paid_at = now(), transfer_state = 'matched',
            binance_order_id = movement->>'order_id', binance_transaction_id = movement->>'transaction_id',
            transferred_at = (movement->>'transferred_at')::timestamptz
          WHERE id = payment.id;
          RETURN NEXT payment.id;
        EXCEPTION WHEN unique_violation THEN
          UPDATE public.binance_payments SET transfer_state = 'used', requested_binance_order_id = NULL WHERE id = payment.id;
        END;
        CONTINUE;
      END IF;
    END IF;

    IF candidate_count > 0 THEN
      UPDATE public.binance_payments SET transfer_state = CASE WHEN can_request_id THEN 'ambiguous' ELSE 'review' END
      WHERE id = payment.id;
    ELSIF payment.requested_binance_order_id IS NOT NULL THEN
      UPDATE public.binance_payments SET transfer_state = 'ambiguous', requested_binance_order_id = NULL WHERE id = payment.id;
    ELSIF payment.transfer_state NOT IN ('ambiguous', 'review', 'used')
      AND p_checked_through >= payment.transfer_expires_at + interval '10 minutes' THEN
      UPDATE public.binance_payments SET status = 'expired' WHERE id = payment.id;
    END IF;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reconcile_binance_transfers(text,jsonb,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_binance_transfers(text,jsonb,timestamptz) TO service_role;
NOTIFY pgrst, 'reload schema';

-- The job remains idle until matching secrets exist in Vault.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  CREATE EXTENSION IF NOT EXISTS pg_net;
  PERFORM cron.schedule('binance-pay-reconcile', '* * * * *', $job$
    SELECT net.http_post(
      url := rtrim(project.decrypted_secret, '/') || '/functions/v1/binance-pay-reconcile',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-secret', worker.decrypted_secret),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    )
    FROM vault.decrypted_secrets project, vault.decrypted_secrets worker
    WHERE project.name = 'binance_transfer_project_url' AND worker.name = 'binance_transfer_worker_secret';
  $job$);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'No se pudo programar la conciliación de Binance Pay: %', SQLERRM;
END;
$$;

CREATE FUNCTION public.admin_recent_binance_transfer_deliveries()
RETURNS TABLE(payment_id uuid, paid_at timestamptz, amount numeric, currency text, is_renewal boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id, p.paid_at, p.amount, p.currency,
    NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p.delivery_lines) line WHERE line->>'renewal' IS DISTINCT FROM 'true')
  FROM public.binance_payments p
  WHERE public.has_role(auth.uid(), 'admin') AND p.payment_channel = 'transfer'
    AND p.status = 'paid' AND p.delivery_status = 'delivered'
  ORDER BY p.paid_at DESC, p.id
  LIMIT 10;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_recent_binance_transfer_deliveries() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_recent_binance_transfer_deliveries() TO authenticated;

CREATE FUNCTION public.my_recent_binance_transfer_deliveries()
RETURNS TABLE(payment_id uuid, is_renewal boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id,
    NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p.delivery_lines) line WHERE line->>'renewal' IS DISTINCT FROM 'true')
  FROM public.binance_payments p
  WHERE p.user_id = auth.uid() AND p.payment_channel = 'transfer'
    AND p.status = 'paid' AND p.delivery_status = 'delivered'
    AND p.paid_at >= now() - interval '7 days'
  ORDER BY p.paid_at DESC, p.id
  LIMIT 10;
$$;
REVOKE EXECUTE ON FUNCTION public.my_recent_binance_transfer_deliveries() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_recent_binance_transfer_deliveries() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_pending_automatic_deliveries()
RETURNS TABLE(payment_id uuid, paid_at timestamptz, amount numeric, currency text, delivery_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id, coalesce(p.paid_at, p.created_at), p.amount, p.currency,
    CASE WHEN p.status = 'pending' THEN 'transfer_review' ELSE p.delivery_status END
  FROM public.binance_payments p
  WHERE public.has_role(auth.uid(), 'admin') AND p.delivery_lines IS NOT NULL
    AND ((p.status = 'paid' AND p.delivery_status IN ('pending', 'manual'))
      OR (p.status = 'pending' AND p.payment_channel = 'transfer' AND p.transfer_state = 'review'))
  ORDER BY (p.status = 'paid') DESC, coalesce(p.paid_at, p.created_at), p.id
  LIMIT 100;
$$;
NOTIFY pgrst, 'reload schema';
