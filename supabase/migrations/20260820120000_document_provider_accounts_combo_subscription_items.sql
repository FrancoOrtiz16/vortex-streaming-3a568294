-- Migración de corrección de documentación — 2026-08-20
-- Igual que 20260712120000_documentar_estado_real_migraciones.sql: esta
-- migración NO cambia nada en la base de datos real. `provider_accounts` y
-- `combo_subscription_items` (las tablas con las credenciales reales de las
-- cuentas de proveedor y de los perfiles vendidos en combos) se crearon en
-- producción sin quedar registradas en ningún archivo de este directorio —
-- solo aparecían referenciadas en migraciones posteriores que las alteraban.
-- Se re-declaran aquí tal cual existen hoy (columnas, constraints, RLS y
-- políticas), verificado el 2026-08-20 contra producción vía el SQL Editor
-- de Supabase, para que el historial de migraciones vuelva a ser fuente de
-- verdad de esta parte del esquema.
--
-- NOTA (no ejecutable, solo documentación): provider_accounts.credential_email
-- y credential_password se guardan en texto plano — a diferencia de
-- subscriptions/combo_subscription_items, que sí están cifradas con
-- pgp_sym_encrypt (get_provider_stock() desencripta estas últimas antes de
-- comparar, pero compara pa.credential_email directo, sin desencriptar).
-- Es un hallazgo de seguridad real, no algo a corregir en esta migración de
-- documentación — requiere re-encriptar filas existentes y actualizar las
-- funciones que hoy comparan en texto plano.

CREATE TABLE IF NOT EXISTS public.provider_accounts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  service_name text NOT NULL,
  credential_email text NOT NULL,
  credential_password text NOT NULL,
  provider_id text,
  expiry_date date,
  notes text,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  total_profiles integer NOT NULL DEFAULT 1,
  CONSTRAINT provider_accounts_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.combo_subscription_items (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  subscription_id uuid,
  service_id uuid,
  service_name text NOT NULL,
  credential_email text,
  credential_password text,
  profile_name text,
  profile_pin text,
  sort_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  combo_subscription_id uuid,
  CONSTRAINT combo_subscription_items_pkey PRIMARY KEY (id),
  CONSTRAINT combo_subscription_items_service_id_fkey
    FOREIGN KEY (service_id) REFERENCES public.services(id) ON DELETE SET NULL,
  CONSTRAINT combo_subscription_items_subscription_id_fkey
    FOREIGN KEY (subscription_id) REFERENCES public.subscriptions(id) ON DELETE CASCADE
);

ALTER TABLE public.provider_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.combo_subscription_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin full access provider_accounts" ON public.provider_accounts;
CREATE POLICY "Admin full access provider_accounts"
ON public.provider_accounts
FOR ALL
TO public
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = auth.uid() AND user_roles.role = 'admin'::app_role
  )
);

DROP POLICY IF EXISTS "combo_sub_items_admin_all" ON public.combo_subscription_items;
CREATE POLICY "combo_sub_items_admin_all"
ON public.combo_subscription_items
FOR ALL
TO public
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = auth.uid() AND user_roles.role = 'admin'::app_role
  )
);

DROP POLICY IF EXISTS "combo_sub_items_user_insert" ON public.combo_subscription_items;
CREATE POLICY "combo_sub_items_user_insert"
ON public.combo_subscription_items
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.subscriptions
    WHERE subscriptions.id = combo_subscription_items.subscription_id
      AND subscriptions.user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "combo_sub_items_user_read" ON public.combo_subscription_items;
CREATE POLICY "combo_sub_items_user_read"
ON public.combo_subscription_items
FOR SELECT
TO public
USING (
  EXISTS (
    SELECT 1 FROM public.subscriptions
    WHERE subscriptions.id = combo_subscription_items.subscription_id
      AND subscriptions.user_id = auth.uid()
  )
);
