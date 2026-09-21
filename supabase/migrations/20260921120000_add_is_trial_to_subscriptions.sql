-- Agrega el flag de "prueba gratuita" a subscriptions.
--
-- Contexto: al crear una suscripción manual desde el panel admin, ahora se
-- puede marcar como prueba gratuita (custom_price = 0, is_trial = true).
-- Las pruebas gratuitas no deben contar como venta en los dashboards de
-- ventas/ranking de resellers mientras is_trial = true. Al renovarse y
-- pagarse normalmente, approvePayment() (src/services/orderService.ts)
-- limpia is_trial y fija custom_price al precio real cobrado, para que
-- pase a contar como una suscripción paga normal.
--
-- IMPORTANTE (ver CLAUDE.md): este .sql queda versionado acá para que quede
-- registro, pero el repo no lo aplica solo — hay que correrlo a mano en el
-- SQL Editor de Supabase.

alter table public.subscriptions
  add column if not exists is_trial boolean not null default false;

comment on column public.subscriptions.is_trial is
  'Suscripción creada manualmente como prueba gratuita. No cuenta como venta en los dashboards de ventas/ranking mientras sea true. Se limpia a false cuando se aprueba un pago de renovación (ver approvePayment en orderService.ts).';
