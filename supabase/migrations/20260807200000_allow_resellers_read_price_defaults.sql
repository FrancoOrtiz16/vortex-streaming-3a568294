-- reseller_price_defaults solo tenía la política "Admins can manage reseller
-- price defaults" (FOR ALL, restringida a admins), lo que bloqueaba también
-- el SELECT de los resellers. Por eso el panel del reseller mostraba "—" en
-- Costo/Ganancia aunque el admin ya hubiera definido un precio tipo reseller
-- para ese servicio: la consulta se ejecutaba pero RLS devolvía cero filas.
-- Esta política agrega solo lectura para resellers, sin tocar los permisos
-- de escritura (siguen siendo exclusivos del admin).
DROP POLICY IF EXISTS "Resellers can view reseller price defaults" ON public.reseller_price_defaults;
CREATE POLICY "Resellers can view reseller price defaults"
ON public.reseller_price_defaults
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'reseller'::app_role));

NOTIFY pgrst, 'reload schema';
