-- Los servicios "Cuenta Completa" (a diferencia de los perfiles
-- compartidos) se registran con el correo del propio cliente, no con una
-- cuenta de provider_accounts. Hasta ahora esa información solo se pedía
-- por WhatsApp después de la compra. requested_email guarda lo que el
-- cliente ingresó en el checkout, para que el admin lo vea directamente al
-- entregar la credencial. Mismo patrón que gaming_topup_orders.email para
-- las recargas que requieren correo.
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS requested_email text;
