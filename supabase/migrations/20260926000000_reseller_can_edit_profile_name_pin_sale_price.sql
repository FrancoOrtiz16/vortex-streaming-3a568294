-- Regresión del fix 20260819130000 (fix_trigger_reverting_reseller_sale_price).
--
-- La migración 20260901013616 (endurecimiento de seguridad) volvió a crear
-- prevent_subscription_sensitive_self_update() partiendo de la versión
-- vieja y agregó de nuevo, para TODO no-admin:
--   NEW.profile_name        := OLD.profile_name;
--   NEW.profile_pin         := OLD.profile_pin;
--   NEW.reseller_sale_price := OLD.reseller_sale_price;
-- Resultado: el reseller edita "Nombre del cliente" / PIN / "Tu precio" en
-- su panel, Suapabase responde { error: null } (la fila sí se toca, solo que
-- el trigger pisa esos campos antes del commit), el UI muestra "Cambios
-- guardados" y al recargar vuelve el valor anterior — el mismo fallo
-- silencioso que ya se había corregido el 2026-08-19.
--
-- Esas tres columnas son del reseller por diseño (son SU etiqueta de
-- cliente, el PIN de perfil que le pasa a su cliente y el precio al que se
-- lo revendió; ResellerDashboard.handleSave las escribe). Se liberan solo
-- para usuarios con rol reseller: un cliente final sigue sin poder tocarlas,
-- igual que en la versión del 2026-09-01. El resto de las protecciones
-- (credenciales, precios de compra, fechas, status, etc.) queda igual.
--
-- No versionada como migración automática: correr este bloque a mano en el
-- SQL Editor de Supabase (ver MIGRATIONS_HISTORY.md).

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
  NEW.provider_account_id := OLD.provider_account_id;
  NEW.custom_price := OLD.custom_price;
  NEW.discount_percentage := OLD.discount_percentage;
  NEW.promo_code_id := OLD.promo_code_id;
  NEW.duration_days := OLD.duration_days;
  NEW.next_renewal := OLD.next_renewal;
  NEW.last_renewal := OLD.last_renewal;
  NEW.reposicion_started_at := OLD.reposicion_started_at;
  NEW.subscription_code := OLD.subscription_code;

  -- Datos propios del reseller sobre su cliente: editables solo por él.
  IF NOT public.has_role(auth.uid(), 'reseller') THEN
    NEW.profile_name := OLD.profile_name;
    NEW.profile_pin := OLD.profile_pin;
    NEW.reseller_sale_price := OLD.reseller_sale_price;
  END IF;

  -- A customer can only put their own subscription into a "requested" state;
  -- only an admin can activate/confirm it.
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status NOT IN ('pending_approval', 'cancelled', 'renewal_requested') THEN
    NEW.status := OLD.status;
  END IF;

  RETURN NEW;
END;
$$;
