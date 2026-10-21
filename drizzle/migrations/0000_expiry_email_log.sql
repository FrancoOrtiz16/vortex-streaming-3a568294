CREATE TABLE public.expiry_email_log (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null,
  kind text not null,
  sent_on date not null,
  created_at timestamptz not null default now(),
  unique (subscription_id, kind, sent_on)
);
GRANT ALL ON public.expiry_email_log TO service_role;
GRANT SELECT ON public.expiry_email_log TO authenticated;
ALTER TABLE public.expiry_email_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read expiry email log" ON public.expiry_email_log FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));