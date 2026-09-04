-- Segunda capa de protección para el auto-costeo de perfiles (ver
-- 20260903020000_auto_profile_provider_cost.sql).
--
-- Ese trigger solo evalúa, en el instante en que se aprueba el pago, si el
-- correo de la suscripción ya pertenece a una cuenta completa rastreada.
-- Problema: si en ese momento el correo real todavía no estaba cargado (o
-- era otro) se crea la fila "profile" — pero si DESPUÉS el admin le carga
-- a esa suscripción el correo real, que resulta ser una cuenta completa
-- que ya existe en Costos de Proveedor, la fila "profile" queda duplicada:
-- esa venta ya se cuenta sola dentro del conteo de activos de la cuenta
-- completa, y además tiene su propia fila "profile" con costo aparte.
--
-- Este trigger corre sobre subscriptions cada vez que credential_email
-- cambia: si el nuevo correo (desencriptado) ya coincide con una cuenta
-- completa rastreada, borra la fila de Costos de Proveedor tipo "profile"
-- que estaba vinculada a esa suscripción.
--
-- Igual que el trigger original, está envuelto en su propio manejo de
-- errores: un problema acá nunca debe impedir que se guarden las
-- credenciales de una suscripción.

CREATE OR REPLACE FUNCTION public.auto_cleanup_profile_provider_cost()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _enc_key text;
  _sub_email text;
  _account_match_exists boolean;
BEGIN
  BEGIN
    IF NEW.credential_email IS NULL THEN
      RETURN NEW;
    END IF;

    _enc_key := private.enc_key();
    _sub_email := lower(trim(public._try_decrypt_legacy(NEW.credential_email, _enc_key)));

    IF _sub_email IS NULL OR _sub_email = '' THEN
      RETURN NEW;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.provider_costs pc
      WHERE pc.tipo = 'account'
        AND (
          (NEW.provider_account_id IS NOT NULL AND pc.provider_account_id = NEW.provider_account_id)
          OR (
            pc.account_email IS NOT NULL
            AND lower(trim(pc.account_email)) = _sub_email
          )
        )
    ) INTO _account_match_exists;

    IF _account_match_exists THEN
      DELETE FROM public.provider_costs
      WHERE tipo = 'profile' AND linked_subscription_id = NEW.id;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'auto_cleanup_profile_provider_cost falló para subscription %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_auto_cleanup_profile_provider_cost ON public.subscriptions;

CREATE TRIGGER trg_auto_cleanup_profile_provider_cost
  AFTER UPDATE OF credential_email ON public.subscriptions
  FOR EACH ROW
  WHEN (NEW.credential_email IS DISTINCT FROM OLD.credential_email)
  EXECUTE FUNCTION public.auto_cleanup_profile_provider_cost();

-- Limpieza puntual: borra ahora mismo cualquier fila "profile" que ya haya
-- quedado duplicada por este motivo antes de que existiera el trigger de
-- arriba (el caso puntual que ya se detectó).
DELETE FROM public.provider_costs pc
WHERE pc.tipo = 'profile'
  AND EXISTS (
    SELECT 1
    FROM public.subscriptions s
    JOIN public.provider_costs acc ON acc.tipo = 'account'
    WHERE s.id = pc.linked_subscription_id
      AND (
        (s.provider_account_id IS NOT NULL AND acc.provider_account_id = s.provider_account_id)
        OR (
          acc.account_email IS NOT NULL
          AND s.credential_email IS NOT NULL
          AND lower(trim(acc.account_email)) = lower(trim(public._try_decrypt_legacy(s.credential_email, private.enc_key())))
        )
      )
  );
