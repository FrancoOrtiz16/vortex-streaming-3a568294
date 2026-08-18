// Avisa por Web Push a los resellers cuando el admin ajusta los precios que
// se les configuran (funciona con la app/pestaña cerrada). El mensaje es fijo
// y se arma en el servidor (no viaja texto libre del cliente); solo un admin
// autenticado puede disparar el envío. Si el body trae `resellerIds`, el
// aviso se limita a esos resellers (los que realmente tuvieron un cambio de
// precio); si se omite, se envía a todos los resellers como respaldo.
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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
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
    if (!callerRole) return json({ error: 'Solo un administrador puede enviar este aviso' }, 403);

    const payload = await req.json().catch(() => ({}));
    const requestedResellerIds = Array.isArray(payload?.resellerIds)
      ? payload.resellerIds.filter((id: unknown) => typeof id === 'string')
      : null;
    if (requestedResellerIds && requestedResellerIds.length === 0) {
      return json({ sent: 0, reason: 'sin destinatarios' });
    }

    const message = {
      title: '💲 Tus precios de reseller cambiaron',
      body: 'Ajustamos los precios que te configuramos. Revisa tu comparativa y actualiza tus precios de venta.',
      url: '/reseller/precios',
      tag: 'reseller-price-update',
    };

    // Siempre se filtra por role='reseller' en el servidor, aunque el
    // cliente ya haya mandado una lista puntual, para no confiar ciegamente
    // en ids arbitrarios que pudieran llegar en el body.
    let roleQuery = admin.from('user_roles').select('user_id').eq('role', 'reseller');
    if (requestedResellerIds) roleQuery = roleQuery.in('user_id', requestedResellerIds);
    const { data: resellerRoles } = await roleQuery;
    const resellerIds = (resellerRoles || []).map((r: any) => r.user_id);
    if (resellerIds.length === 0) return json({ sent: 0, reason: 'sin resellers' });

    const { data: subs } = await admin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .in('user_id', resellerIds);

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
        console.error('[send-reseller-price-push] fallo envío', status ?? '', err?.message ?? err);
      }
    }));

    if (stale.length) await admin.from('push_subscriptions').delete().in('id', stale);

    return json({ sent, removed: stale.length, total: subs.length });
  } catch (err: any) {
    console.error('[send-reseller-price-push] error', err?.message ?? err);
    return json({ error: String(err?.message ?? err) }, 500);
  }
});
