CREATE TABLE public.binance_payments (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  merchant_trade_no text NOT NULL UNIQUE,
  prepay_id text,
  checkout_url text,
  qr_content text,
  amount numeric NOT NULL,
  currency text NOT NULL DEFAULT 'USDT',
  status text NOT NULL DEFAULT 'pending',
  order_id uuid,
  subscription_ids uuid[] NOT NULL DEFAULT '{}',
  description text,
  raw jsonb,
  paid_at timestamp with time zone,
  notified_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT ON public.binance_payments TO authenticated;
GRANT ALL ON public.binance_payments TO service_role;

ALTER TABLE public.binance_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own binance payments"
ON public.binance_payments FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can update binance payments"
ON public.binance_payments FOR UPDATE TO authenticated
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE INDEX idx_binance_payments_user ON public.binance_payments(user_id);
CREATE INDEX idx_binance_payments_status ON public.binance_payments(status);

CREATE TRIGGER update_binance_payments_updated_at
BEFORE UPDATE ON public.binance_payments
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();