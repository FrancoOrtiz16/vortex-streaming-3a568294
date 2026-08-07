-- Plantillas de mensajes de WhatsApp personalizables por cada reseller.
-- Cada reseller edita sus propios mensajes de "enviar credenciales",
-- "notificar renovación" y "notificar renovación aprobada" sin afectar
-- a los demás resellers (aislados por reseller_id + RLS).
CREATE TABLE IF NOT EXISTS public.reseller_message_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  template_type text NOT NULL CHECK (template_type IN ('send_credentials', 'notify_renewal', 'notify_renewal_approved')),
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reseller_id, template_type)
);

ALTER TABLE public.reseller_message_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Resellers manage their own message templates" ON public.reseller_message_templates;
CREATE POLICY "Resellers manage their own message templates"
ON public.reseller_message_templates
FOR ALL
TO authenticated
USING (auth.uid() = reseller_id)
WITH CHECK (auth.uid() = reseller_id);

CREATE OR REPLACE FUNCTION public.set_reseller_message_templates_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reseller_message_templates_set_updated_at ON public.reseller_message_templates;
CREATE TRIGGER reseller_message_templates_set_updated_at
BEFORE UPDATE ON public.reseller_message_templates
FOR EACH ROW EXECUTE FUNCTION public.set_reseller_message_templates_updated_at();

NOTIFY pgrst, 'reload schema';
