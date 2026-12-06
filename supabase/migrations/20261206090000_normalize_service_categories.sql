BEGIN;
SET LOCAL lock_timeout = '3s';

UPDATE public.services AS service
SET category = category.name
FROM public.categories AS category
WHERE service.category = category.id::text
  AND service.category IS DISTINCT FROM category.name;

WITH canonical_names AS (
  SELECT lower(btrim(name)) AS category_key, min(name) AS name
  FROM public.categories
  GROUP BY lower(btrim(name))
  HAVING count(*) = 1
)
UPDATE public.services AS service
SET category = canonical.name
FROM canonical_names AS canonical
WHERE lower(btrim(service.category)) = canonical.category_key
  AND service.category IS DISTINCT FROM canonical.name;

COMMIT;
