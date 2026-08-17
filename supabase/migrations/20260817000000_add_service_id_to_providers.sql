-- 20260815120000_create_providers.sql declara la columna service_id dentro
-- de un CREATE TABLE IF NOT EXISTS. Como la tabla providers ya existía en la
-- base real desde antes de que esa columna se agregara al archivo, ese
-- CREATE TABLE es un no-op silencioso: la columna nunca se creó de verdad,
-- aunque el frontend (ProviderCostsSection.tsx) y los tipos generados
-- (types.ts) ya asumen que existe. Resultado: todo insert a providers que
-- incluya service_id falla con 400 ("column providers.service_id does not
-- exist").
--
-- Se agrega con ALTER TABLE ... ADD COLUMN IF NOT EXISTS, que sí es seguro
-- de re-ejecutar contra una tabla que ya existe.
ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS service_id uuid REFERENCES public.services(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_providers_service_id ON public.providers(service_id);
