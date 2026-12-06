// Envía notificaciones Web Push a los administradores (funciona con la app cerrada).
// El cuerpo solo indica QUÉ evento ocurrió; el contenido del mensaje se reconstruye
// leyendo la fila real en la base de datos, para que nadie pueda inyectar texto.
// Solo un admin autenticado puede invocarla: se verifica el JWT del caller y su rol
// antes de mandar nada, así nadie puede dispararla a mano desde la consola del navegador.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import * as webpush from 'jsr:@negrel/webpush@0.3.0';
import { corsHeaders } from '../_shared/cors.ts';

declare const Deno: any;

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

const FALLBACK_RATE = 95;

/** Misma regla que el frontend (useCurrencyConverter.shouldUseVES): un método
 * de pago móvil/transferencia se cobra y se muestra en bolívares. */
const isVesPaymentMethod = (method: string | null | undefined) => {
  if (!method) return false;
  const normalized = method
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();
  return /(pago movil|pagomovil|transferencia)/.test(normalized);
};

async function getUsdVesRate(): Promise<number> {
  const { data } = await admin.from('app_settings').select('value').eq('key', 'usd_ves_rate').maybeSingle();
  const parsed = parseFloat(String(data?.value ?? ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : FALLBACK_RATE;
}

/** Formatea un monto SIEMPRE en las dos monedas: $ y su equivalente en Bs.
 * OJO: `payment_history.amount` NO es siempre USD — el checkout lo guarda ya
 * convertido a bolívares cuando el método es pago móvil/transferencia
 * (submitOrder.ts `toRowAmount`). Hay que normalizar según el método o una
 * compra de $10 aparecería como "$1,000 (100,000 Bs.)". */
function formatAmount(storedAmount: unknown, method: string | null | undefined, rate: number): string {
  const amount = Number(storedAmount) || 0;
  const amountUsd = isVesPaymentMethod(method) ? amount / rate : amount;
  const usd = `$${amountUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const ves = `${(amountUsd * rate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.`;
  return `${usd} (${ves})`;
}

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
  if (type === 'binance_manual_delivery' && id) {
    const { data: payment } = await admin.from('binance_payments')
      .select('user_id, subscription_ids').eq('id', id).eq('status', 'paid').maybeSingle();
    if (!payment?.subscription_ids?.length) return null;

    const { data: pending } = await admin.from('subscriptions').select('service_name')
      .eq('user_id', payment.user_id).in('id', payment.subscription_ids).eq('status', 'procesando_credenciales');
    if (!pending?.length) return null;
    const buyer = await getCustomerName(payment.user_id);
    const services = [...new Set(pending.map((item) => item.service_name))].join(', ');
    return {
      title: 'Pago confirmado por Binance Pay',
      body: `${buyer} · ${services}\nEntrega de credenciales pendiente`,
      url: '/admin-access/subscriptions',
      tag: `binance-manual-delivery-${id}`,
    };
  }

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
    const ratingValue = Math.max(1, Math.min(5, Number(data.rating) || 0));
    const stars = '★'.repeat(ratingValue) + '☆'.repeat(5 - ratingValue);
    return {
      title: `⭐ Nueva reseña (${ratingValue}/5) de ${customerName}`,
      body: `${svc?.name ? svc.name + ' — ' : ''}${stars}\n${(data.comment || 'Sin comentario').slice(0, 120)}`,
      url: '/admin-access/reviews',
      tag: `review-${id}`,
    };
  }

  if (type === 'purchase' && id) {
    const { data } = await admin
      .from('payment_history')
      .select('amount, method, status, subscription_id, gaming_order_id, user_id, created_at')
      .eq('id', id)
      .maybeSingle();
    if (!data) return null;
    // Solo alertar cuando el pago realmente necesita revisión. Las filas que
    // se insertan ya con status 'approved' (aprobación de renovación, orden
    // gaming o alta manual) son registros de auditoría, no compras nuevas:
    // el admin ya generó ese evento él mismo, así que no debe re-notificarse.
    if (data.status !== 'pending_approval') return null;
    const [customerName, rate, serviceName, gamingName] = await Promise.all([
      getCustomerName(data.user_id),
      getUsdVesRate(),
      data.subscription_id
        ? admin
            .from('subscriptions')
            .select('service_name')
            .eq('id', data.subscription_id)
            .maybeSingle()
            .then(({ data: sub }: any) => sub?.service_name ?? null)
        : Promise.resolve(null),
      data.gaming_order_id
        ? admin
            .from('gaming_topup_orders')
            .select('product_name, player_id')
            .eq('id', data.gaming_order_id)
            .maybeSingle()
            .then(({ data: g }: any) => (g ? `${g.product_name}${g.player_id ? ` (ID ${g.player_id})` : ''}` : null))
        : Promise.resolve(null),
    ]);
    // Qué compró: preferimos el detalle completo del pedido (puede traer varios
    // ítems del carrito); si no hay pedido, caemos a la suscripción o la recarga.
    let productLabel: string | null = gamingName ?? serviceName;
    if (data.user_id) {
      const since = new Date(new Date(data.created_at).getTime() - 10 * 60 * 1000).toISOString();
      const { data: order } = await admin
        .from('orders')
        .select('product_name, created_at')
        .eq('user_id', data.user_id)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (order?.product_name) productLabel = order.product_name;
    }
    const methodLabel = data.method || 'pago manual';
    return {
      title: `💰 Nueva compra de ${customerName}`,
      body: `${productLabel ? productLabel + '\n' : ''}${formatAmount(data.amount, data.method, rate)} vía ${methodLabel} — pendiente de revisión`,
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
      body: `${data.product_name} — $${Number(data.total ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      url: '/admin-access/sales',
      tag: `order-${id}`,
    };
  }

  // Envío nuevo desde el portal de proveedores (ver
  // 20261114000000_provider_portal.sql): producto, cambio de precio,
  // promoción o combo, siempre pendiente de aprobación.
  if (type === 'provider_submission' && id) {
    const { data } = await admin
      .from('provider_submissions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!data) return null;
    const money = (n: unknown) => `$${(Number(n) || 0).toFixed(2)}`;
    const prev = data.previous_cost === null ? null : Number(data.previous_cost);
    const cost = Number(data.cost) || 0;
    let title = `🆕 ${data.provider_name}: producto nuevo`;
    let body = `${data.product_name} — ${money(cost)}`;
    if (data.kind === 'stock') {
      const qty = data.available_qty === null || data.available_qty === undefined ? null : Number(data.available_qty);
      title = qty === 0 ? `⛔ ${data.provider_name}: se le agotó un producto` : `📦 ${data.provider_name}: stock actualizado`;
      body = `${data.product_name}: ${qty === 0 ? 'sin stock' : `${qty} disponible${qty === 1 ? '' : 's'}`}`;
    } else if (data.kind === 'combo') {
      title = `🧩 ${data.provider_name}: combo nuevo`;
    } else if (data.kind === 'price_change') {
      const up = prev !== null && cost > prev;
      title = `${up ? '📈' : '📉'} ${data.provider_name}: ${up ? 'aumento' : 'baja'} de precio`;
      body = `${data.product_name}: ${prev !== null ? money(prev) + ' → ' : ''}${money(cost)}`;
    } else if (data.kind === 'promo') {
      const until = data.promo_ends_at
        ? new Date(data.promo_ends_at).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', timeZone: 'America/Caracas' })
        : '';
      title = `🏷️ ${data.provider_name}: promoción`;
      body = `${data.product_name}: ${prev !== null ? money(prev) + ' → ' : ''}${money(cost)}${until ? ` hasta el ${until}` : ''}`;
    }
    return {
      title,
      body: `${body}\nEsperando tu aprobación`,
      url: '/admin-access/providers',
      tag: `provider-submission-${id}`,
    };
  }

  // El bot de WhatsApp se pausó solo (ver _whatsapp_bot_pause en
  // 20261005000000_whatsapp_bot.sql): el motivo se lee de app_settings.
  if (type === 'whatsapp_bot') {
    const { data } = await admin.from('app_settings').select('value').eq('key', 'whatsapp_bot_status').maybeSingle();
    return {
      title: '⚠️ Bot de WhatsApp pausado',
      body: data?.value || 'El bot de recordatorios se pausó. Revisalo en Ajustes.',
      url: '/admin-access/settings',
      tag: 'whatsapp-bot',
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
    // Dos vías de acceso legítimas y ninguna más:
    // 1) Los triggers de la base de datos, que mandan un secreto compartido.
    // 2) Un admin autenticado (botón de prueba / envío manual del panel).
    const providedSecret = req.headers.get('x-push-trigger-secret');
    let isInternalTrigger = false;
    if (providedSecret) {
      const { data: secretRow } = await admin
        .from('app_settings')
        .select('value')
        .eq('key', 'push_trigger_secret')
        .maybeSingle();
      const accepted = [Deno.env.get('PUSH_TRIGGER_SECRET'), secretRow?.value].filter(Boolean) as string[];
      isInternalTrigger = accepted.includes(providedSecret);

    }


    if (!isInternalTrigger) {
      const authHeader = req.headers.get('Authorization');
      if (!authHeader) return json({ error: 'No autenticado' }, 401);

      const userClient = createClient(
        Deno.env.get('SUPABASE_URL')!,
        Deno.env.get('SUPABASE_ANON_KEY')!,
        { global: { headers: { Authorization: authHeader } } },
      );
      const { data: userData, error: userError } = await userClient.auth.getUser();
      if (userError || !userData?.user) return json({ error: 'No autenticado' }, 401);

      const { data: callerRole } = await admin
        .from('user_roles')
        .select('role')
        .eq('user_id', userData.user.id)
        .eq('role', 'admin')
        .maybeSingle();
      if (!callerRole) return json({ error: 'Solo un administrador puede enviar esta notificación' }, 403);
    }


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
      contactInformation: Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@vortexstreaming.online',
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
