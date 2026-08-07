-- Precio al que el reseller le vendió la suscripción a SU cliente.
-- No confundir con subscriptions.custom_price, que guarda el precio de
-- reseller (el costo que el reseller le paga a la plataforma). La ganancia
-- del reseller es reseller_sale_price - custom_price.
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS reseller_sale_price NUMERIC;

COMMENT ON COLUMN public.subscriptions.reseller_sale_price IS
  'Precio de venta registrado por el reseller para su cliente. Ganancia = reseller_sale_price - custom_price.';

-- Las políticas RLS existentes de subscriptions (subscriptions_update con
-- auth.uid() = user_id) ya permiten que el reseller edite esta columna en
-- sus propias filas, por lo que no se requieren políticas adicionales.

NOTIFY pgrst, 'reload schema';
