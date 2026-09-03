-- Las reseñas de clientes deben ser permanentes: hoy `service_reviews`
-- tiene FKs con ON DELETE CASCADE hacia `services` y `auth.users`, así que
-- borrar un servicio del catálogo o eliminar la cuenta de un usuario borra
-- en cascada sus reseñas. Esto las hace independientes de esas filas:
-- 1) guarda un respaldo permanente del nombre del cliente y del servicio,
--    tomado en el momento de publicar la reseña;
-- 2) cambia las FKs a ON DELETE SET NULL, para que la fila de la reseña
--    nunca se borre (solo pierde la referencia "viva", pero conserva el
--    respaldo).
-- Nota: esto no depende de la lógica interna de get_public_reviews() /
-- submit_service_review() — actúa directo sobre la tabla vía un trigger,
-- sin importar cómo se hizo el INSERT.

ALTER TABLE public.service_reviews
  ADD COLUMN IF NOT EXISTS reviewer_display_name text,
  ADD COLUMN IF NOT EXISTS service_name_snapshot text;

-- Respaldo de las reseñas ya existentes, con los datos actuales.
UPDATE public.service_reviews sr
SET reviewer_display_name = COALESCE(p.display_name, p.email, 'Cliente')
FROM public.profiles p
WHERE p.user_id = sr.user_id
  AND sr.reviewer_display_name IS NULL;

UPDATE public.service_reviews sr
SET service_name_snapshot = s.name
FROM public.services s
WHERE s.id = sr.service_id
  AND sr.service_name_snapshot IS NULL;

UPDATE public.service_reviews
SET reviewer_display_name = 'Cliente'
WHERE reviewer_display_name IS NULL;

-- Las columnas deben admitir NULL para poder usar ON DELETE SET NULL.
ALTER TABLE public.service_reviews
  ALTER COLUMN user_id DROP NOT NULL,
  ALTER COLUMN service_id DROP NOT NULL;

ALTER TABLE public.service_reviews
  DROP CONSTRAINT IF EXISTS service_reviews_user_id_fkey,
  DROP CONSTRAINT IF EXISTS service_reviews_service_id_fkey;

ALTER TABLE public.service_reviews
  ADD CONSTRAINT service_reviews_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD CONSTRAINT service_reviews_service_id_fkey
    FOREIGN KEY (service_id) REFERENCES public.services(id) ON DELETE SET NULL;

-- A partir de ahora, toda reseña nueva guarda su propio respaldo al
-- insertarse, sin importar si se insertó vía submit_service_review() o
-- directo contra la tabla.
CREATE OR REPLACE FUNCTION public.snapshot_service_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.reviewer_display_name IS NULL AND NEW.user_id IS NOT NULL THEN
    SELECT COALESCE(p.display_name, p.email, 'Cliente')
    INTO NEW.reviewer_display_name
    FROM public.profiles p
    WHERE p.user_id = NEW.user_id;
  END IF;

  IF NEW.reviewer_display_name IS NULL THEN
    NEW.reviewer_display_name := 'Cliente';
  END IF;

  IF NEW.service_name_snapshot IS NULL AND NEW.service_id IS NOT NULL THEN
    SELECT s.name INTO NEW.service_name_snapshot
    FROM public.services s
    WHERE s.id = NEW.service_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_snapshot_service_review ON public.service_reviews;

CREATE TRIGGER trg_snapshot_service_review
  BEFORE INSERT ON public.service_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.snapshot_service_review();
