-- payment_history es la fuente de verdad de ingresos también para
-- recargas gaming. subscription_id ya era nullable (caso "solo renovación"),
-- así que agregar gaming_order_id nullable no rompe validate_payment_amount
-- (esa función retorna temprano cuando subscription_id IS NULL).
ALTER TABLE public.payment_history
  ADD COLUMN IF NOT EXISTS gaming_order_id uuid REFERENCES public.gaming_topup_orders(id);

CREATE INDEX IF NOT EXISTS idx_payment_history_gaming_order_id ON public.payment_history(gaming_order_id);
