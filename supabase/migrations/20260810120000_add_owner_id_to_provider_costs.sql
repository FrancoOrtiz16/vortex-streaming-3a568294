-- Bug: enforce_provider_costs_owner_trg (migración 20260805143809) fija
-- NEW.owner_id en cada INSERT/UPDATE de public.provider_costs, pero esa
-- columna nunca se creó en la tabla (a diferencia de gaming_provider_costs,
-- que sí la tiene desde su creación). Esto hace que TODO insert/update en
-- provider_costs falle con "record \"new\" has no field \"owner_id\"",
-- lo que en la UI se ve como "Error al guardar" al registrar un costo de
-- proveedor.
ALTER TABLE public.provider_costs
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.tenant_owners(user_id);
