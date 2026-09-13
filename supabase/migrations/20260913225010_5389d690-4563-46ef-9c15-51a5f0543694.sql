ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS plan_badge text,
  ADD COLUMN IF NOT EXISTS screen_count integer,
  ADD COLUMN IF NOT EXISTS quality_label text;

ALTER TABLE public.services
  DROP CONSTRAINT IF EXISTS services_screen_count_nonnegative;

ALTER TABLE public.services
  ADD CONSTRAINT services_screen_count_nonnegative
  CHECK (screen_count IS NULL OR screen_count >= 0);