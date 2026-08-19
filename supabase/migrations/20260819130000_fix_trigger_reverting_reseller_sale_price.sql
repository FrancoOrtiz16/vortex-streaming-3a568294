-- prevent_subscription_sensitive_self_update() revertía reseller_sale_price a su
-- valor anterior (NEW.reseller_sale_price := OLD.reseller_sale_price) en cada
-- UPDATE hecho por un reseller no-admin. Esa columna sí es editable por el
-- reseller por diseño (ver 20260807180000_add_reseller_sale_price_to_subscriptions.sql:
-- "las políticas RLS ya permiten que el reseller edite esta columna en sus
-- propias filas"), pero el trigger la incluyó por error junto a las columnas
-- realmente sensibles (service_id, credential_email, custom_price, etc.).
-- Resultado: el reseller guardaba "Tu precio" desde el panel, Supabase
-- devolvía { error: null } (la fila sí se tocaba, solo que el trigger pisaba
-- ese campo antes del commit), el UI mostraba "Cambios guardados" y al
-- recargar el precio volvía a su valor anterior — un fallo silencioso.

CREATE OR REPLACE FUNCTION public.prevent_subscription_sensitive_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  NEW.service_id := OLD.service_id;
  NEW.service_name := OLD.service_name;
  NEW.user_id := OLD.user_id;
  NEW.credential_email := OLD.credential_email;
  NEW.credential_password := OLD.credential_password;
  NEW.custom_price := OLD.custom_price;
  NEW.duration_days := OLD.duration_days;
  NEW.next_renewal := OLD.next_renewal;
  NEW.last_renewal := OLD.last_renewal;

  RETURN NEW;
END;
$$;
