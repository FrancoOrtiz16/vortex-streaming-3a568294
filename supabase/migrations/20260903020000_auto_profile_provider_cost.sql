-- Automatiza la creación de costos de proveedor tipo "Perfil directo" para
-- casos excepcionales (Canva, Vix, Crunchyroll, y cualquier otro servicio
-- que se sume después con el mismo patrón) donde cada venta es su propia
-- cuenta/credencial, no un perfil dentro de una cuenta compartida.
--
-- Al aprobarse un pago de una suscripción:
--   1) Si el correo de esa suscripción ya pertenece a una cuenta rastreada
--      como "Cuenta completa" en Costos de Proveedor (por vínculo real
--      provider_account_id o, en filas viejas, por correo desencriptado
--      igual), NO se crea nada — esa venta ya se cuenta sola dentro del
--      conteo de activos de esa cuenta. Esto es lo más importante: nunca
--      duplicar un costo que ya se está rastreando por otro lado.
--   2) Si no, y el servicio tiene un "producto madre" cargado en
--      Proveedores (costo real que le pagamos al proveedor por ese
--      servicio), se crea automáticamente la fila de Costos de Proveedor
--      tipo "Perfil", ya vinculada a esa suscripción puntual (sin que el
--      admin tenga que tipear el ID VORTEX-XXXXXXXX a mano) y con el costo
--      por perfil calculado del producto madre (cost_per_account /
--      profiles_per_account), igual que hace hoy "Vincular a proveedor" a
--      mano en el formulario.
--   3) Si no hay producto madre ni cuenta rastreada, no se automatiza nada
--      — sigue siendo 100% manual, como hasta ahora.
--
-- Está envuelta en su propio manejo de errores: un problema acá NUNCA debe
-- impedir que un pago se apruebe (payment_history es una tabla crítica).

CREATE OR REPLACE FUNCTION public.auto_create_profile_provider_cost()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _sub RECORD;
  _provider RECORD;
  _enc_key text;
  _sub_email text;
  _account_match_exists boolean;
  _already_created boolean;
  _cost_per_profile numeric;
BEGIN
  BEGIN
    IF NEW.status IS DISTINCT FROM 'approved' THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status = 'approved' THEN
      RETURN NEW; -- ya estaba aprobado antes: no es una transición nueva.
    END IF;
    IF NEW.subscription_id IS NULL THEN
      RETURN NEW;
    END IF;

    SELECT id, service_id, service_name, credential_email, provider_account_id
    INTO _sub
    FROM public.subscriptions
    WHERE id = NEW.subscription_id;

    IF NOT FOUND OR _sub.service_id IS NULL THEN
      RETURN NEW;
    END IF;

    _enc_key := private.enc_key();
    _sub_email := lower(trim(public._try_decrypt_legacy(_sub.credential_email, _enc_key)));

    -- 1) ¿Ya se cuenta sola dentro de una cuenta completa rastreada?
    SELECT EXISTS (
      SELECT 1 FROM public.provider_costs pc
      WHERE pc.tipo = 'account'
        AND (
          (_sub.provider_account_id IS NOT NULL AND pc.provider_account_id = _sub.provider_account_id)
          OR (
            pc.account_email IS NOT NULL
            AND _sub_email IS NOT NULL
            AND lower(trim(pc.account_email)) = _sub_email
          )
        )
    ) INTO _account_match_exists;

    IF _account_match_exists THEN
      RETURN NEW;
    END IF;

    -- No duplicar si ya se creó antes para esta misma suscripción (ej. en
    -- una renovación con un pago aprobado posterior).
    SELECT EXISTS (
      SELECT 1 FROM public.provider_costs WHERE linked_subscription_id = _sub.id
    ) INTO _already_created;

    IF _already_created THEN
      RETURN NEW;
    END IF;

    -- 2) Producto madre del proveedor para este servicio.
    SELECT id, cost_per_account, profiles_per_account
    INTO _provider
    FROM public.providers
    WHERE service_id = _sub.service_id AND is_active = true
    ORDER BY created_at ASC
    LIMIT 1;

    IF NOT FOUND THEN
      RETURN NEW;
    END IF;

    _cost_per_profile := _provider.cost_per_account / GREATEST(_provider.profiles_per_account, 1);

    INSERT INTO public.provider_costs (
      service_name, service_id, tipo, cost_per_account,
      profiles_per_account, provider_id, linked_subscription_id,
      sale_price_per_profile, is_active, notes
    ) VALUES (
      _sub.service_name,
      _sub.service_id,
      'profile',
      _cost_per_profile,
      1,
      _provider.id,
      _sub.id,
      NEW.amount,
      true,
      'Creado automáticamente al aprobarse el pago'
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'auto_create_profile_provider_cost falló para payment_history %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_auto_create_profile_provider_cost ON public.payment_history;

CREATE TRIGGER trg_auto_create_profile_provider_cost
  AFTER INSERT OR UPDATE OF status ON public.payment_history
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_create_profile_provider_cost();
