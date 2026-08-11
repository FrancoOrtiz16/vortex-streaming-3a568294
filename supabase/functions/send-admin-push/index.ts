// Envía notificaciones Web Push a los administradores (funciona con la app cerrada).
// El cuerpo solo indica QUÉ evento ocurrió; el contenido del mensaje se reconstruye
// leyendo la fila real en la base de datos, para que nadie pueda inyectar texto.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import * as webpush from 'jsr:@negrel/webpush@0.3.0';

declare const Deno: any;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);

const money = (n: unknown) => {
  const v = Number(n);
  return Number.isFinite(v) ? `$${v.toFixed(2)}` : '';
};

async function getCustomerName(userId: string | null, emailFallback?: string | null) {
  if (userId) {
    const { data } = await admin
      .from('profiles')
      .select('display_name, email')
      .eq('user_id', userId)
      .maybeSingle();
    if (data?.display_name) return data.display_name;
    if (data?.email) return data.email;
  }
  return emailFallback || 'Cliente Vortex';
}

async function buildMessage(type: string, id: string | null, fallback?: { title?: string; body?: string; url?: string }) {
  if (type === 'review' && id) {
    const { data } = await admin
      .from('service_reviews')
      .select('rating, comment, service_id, user_id')
      .eq('id', id)
      .maybeSingle();
    if (!data) return null;
    const { data: svc } = data.service_id
      ? await admin.from('services').select('name').eq('id', data.service_id).maybeSingle()
      : { data: null as any };
    const customerName = await getCustomerName(data.user_id);
    const stars = '★'.repeat(Math.max(1, Math.min(5, Number(data.rating) || 0)));
    return {
      title: `Nueva reseña de ${customerName} ${stars}`,
      body: `${svc?.name ? svc.name + ' — ' : ''}${(data.comment || 'Sin comentario').slice(0, 120)}`,
      url: '/admin-access/reviews',
      tag: `review-${id}`,
    };
  }

  if (type === 'purchase' && id) {
    const { data } = await admin
      .from('payment_history')
      .select('amount, method, status, subscription_id, user_id')
      .eq('id', id)
      .maybeSingle();
    if (!data) return null;
    const customerName = await getCustomerName(data.user_id);
    return {
      title: `💰 Nueva compra de ${customerName}`,
      body: `${money(data.amount)} vía ${data.method || 'pago manual'} — pendiente de revisión`,
      url: '/admin-access/payments',
      tag: `purchase-${id}`,
    };
  }

  if (type === 'order' && id) {
    const { data } = await admin
      .from('orders')
      .select('product_name, total, customer_email, user_id')
      .eq('id', id)
      .maybeSingle();
    if (!data) return null;
    const customerName = await getCustomerName(data.user_id, data.customer_email);
    return {
      title: `🛒 Nuevo pedido de ${customerName}`,
      body: `${data.product_name} — ${money(data.total)}`,
      url: '/admin-access/sales',
      tag: `order-${id}`,
    };
  }

  if (type === 'test') {
    return {
      title: fallback?.title || 'Vortex Streaming',
      body: fallback?.body || 'Notificación de prueba: todo funciona correctamente.',
      url: fallback?.url || '/admin-access',
      tag: `test-${Date.now()}`,
    };
  }

  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const payload = await req.json().catch(() => ({}));
    const type = String(payload?.type || '');
    const id = payload?.id ? String(payload.id) : null;

    const message = await buildMessage(type, id, payload);
    if (!message) return json({ error: 'Evento no reconocido o registro inexistente' }, 400);

    const { data: adminRoles } = await admin.from('user_roles').select('user_id').eq('role', 'admin');
    const adminIds = (adminRoles || []).map((r: any) => r.user_id);
    if (adminIds.length === 0) return json({ sent: 0, reason: 'sin administradores' });

    const { data: subs } = await admin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .in('user_id', adminIds);

    if (!subs || subs.length === 0) return json({ sent: 0, reason: 'sin dispositivos suscritos' });

    const vapidKeys = await webpush.importVapidKeys(JSON.parse(Deno.env.get('VAPID_KEYS_JSON')!), {
      extractable: false,
    });
    const appServer = await webpush.ApplicationServer.new({
      contactInformation: Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@vortex-streaming.lovable.app',
      vapidKeys,
    });

    let sent = 0;
    const stale: string[] = [];

    await Promise.all(subs.map(async (s: any) => {
      try {
        const subscriber = appServer.subscribe({
          endpoint: s.endpoint,
          keys: { p256dh: s.p256dh, auth: s.auth },
        });
        await subscriber.pushTextMessage(JSON.stringify(message), {});
        sent++;
      } catch (err: any) {
        const status = err?.response?.status;
        if (status === 404 || status === 410) stale.push(s.id);
        console.error('[send-admin-push] fallo envío', status ?? '', err?.message ?? err);
      }
    }));

    if (stale.length) await admin.from('push_subscriptions').delete().in('id', stale);

    return json({ sent, removed: stale.length, total: subs.length });
  } catch (err: any) {
    console.error('[send-admin-push] error', err?.message ?? err);
    return json({ error: String(err?.message ?? err) }, 500);
  }
});
