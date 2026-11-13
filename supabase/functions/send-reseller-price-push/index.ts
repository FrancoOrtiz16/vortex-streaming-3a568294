// Avisa por Web Push a los resellers cuando el admin ajusta los precios que
// se les configuran o la tasa del día (funciona con la app/pestaña cerrada).
// Solo un admin autenticado puede disparar el envío, y el texto se arma en el
// servidor: del cliente solo llegan ids y montos, nunca texto libre.
//
// Body aceptado (una de tres formas):
// - { kind: 'streaming' | 'gaming', changes: [{ product_id, old_price, new_price, reseller_ids }] }
//   → cada reseller recibe SU aviso con el nombre real del producto (leído de
//   `services` / `gaming_products`) y el precio anterior y el nuevo.
// - { kind: 'rate', previousRate } → aviso a todos los resellers con la tasa
//   anterior y la actual (la actual se lee de app_settings.usd_ves_rate).
//   Lo pide el admin al guardar la tasa a mano, o update-usdt-rate (tasa
//   automática) con el secreto x-push-trigger-secret. Después de avisar se
//   guarda la tasa avisada en app_settings.usd_ves_rate_notified, para que
//   la tasa automática compare siempre contra lo último que vieron.
// - { resellerIds } (formato viejo) → aviso genérico de "tus precios
//   cambiaron" a esos resellers; si se omite, a todos.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import * as webpush from 'jsr:@negrel/webpush@0.3.0';
import { corsHeadersFor } from '../_shared/cors.ts';

declare const Deno: any;

interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
}

interface PriceChangeInput {
  product_id: string;
  old_price: number;
  new_price: number;
  reseller_ids: string[];
}

interface NamedChange {
  name: string;
  old_price: number;
  new_price: number;
}

// Cuántos productos se listan en un solo aviso antes de resumir con
// "…y N más" (las notificaciones del sistema cortan textos largos).
const MAX_LISTED_CHANGES = 5;
const MAX_CHANGES = 1000;

const round2 = (value: number) => Math.round(value * 100) / 100;

const toAmount = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const usd = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ves = (value: number) =>
  `${value.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.`;

function parseChanges(raw: unknown[]): PriceChangeInput[] {
  const result: PriceChangeInput[] = [];
  for (const item of raw.slice(0, MAX_CHANGES)) {
    const c = item as Record<string, unknown>;
    const oldPrice = toAmount(c?.old_price);
    const newPrice = toAmount(c?.new_price);
    if (typeof c?.product_id !== 'string' || oldPrice === null || newPrice === null) continue;
    if (round2(oldPrice) === round2(newPrice)) continue;
    const resellerIds = Array.isArray(c.reseller_ids)
      ? (c.reseller_ids as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];
    if (resellerIds.length === 0) continue;
    result.push({ product_id: c.product_id, old_price: oldPrice, new_price: newPrice, reseller_ids: resellerIds });
  }
  return result;
}

async function getUsdVesRate(): Promise<number | null> {
  const { data } = await admin.from('app_settings').select('value').eq('key', 'usd_ves_rate').maybeSingle();
  const parsed = parseFloat(String(data?.value ?? ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Siempre se filtra por role='reseller' en el servidor, aunque el cliente
 * haya mandado una lista puntual, para no confiar ciegamente en ids
 * arbitrarios que pudieran llegar en el body. `null` = todos los resellers. */
async function resellerIdsAmong(ids: string[] | null): Promise<string[]> {
  let query = admin.from('user_roles').select('user_id').eq('role', 'reseller');
  if (ids) query = query.in('user_id', Array.from(new Set(ids)));
  const { data } = await query;
  return (data || []).map((r: any) => r.user_id);
}

/** Nombre real del producto leído de la base (no del body). */
async function productNames(kind: 'streaming' | 'gaming', ids: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids));
  const names = new Map<string, string>();
  if (kind === 'streaming') {
    const { data } = await admin.from('services').select('id, name').in('id', unique);
    (data || []).forEach((row: any) => names.set(row.id, row.name));
  } else {
    const { data } = await admin.from('gaming_products').select('id, game_name, package_name').in('id', unique);
    (data || []).forEach((row: any) => names.set(row.id, [row.game_name, row.package_name].filter(Boolean).join(' — ')));
  }
  return names;
}

function describeChange(change: NamedChange) {
  const diff = round2(change.new_price - change.old_price);
  const trend = diff > 0 ? `sube ${usd(diff)}` : `baja ${usd(-diff)}`;
  return `${change.name}: ${usd(change.old_price)} → ${usd(change.new_price)} (${trend})`;
}

function buildPriceMessage(kind: 'streaming' | 'gaming', changes: NamedChange[]): PushMessage {
  const sorted = [...changes].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  // Tag único por envío: dos avisos seguidos (ej. streaming y después gaming)
  // no se pisan en la bandeja de notificaciones.
  const tag = `reseller-price-update-${kind}-${Date.now()}`;

  if (sorted.length === 1) {
    const [change] = sorted;
    return {
      title: `💲 Precio reseller ajustado: ${change.name}`,
      body: `Producto: ${change.name}\nPrecio anterior: ${usd(change.old_price)}\nPrecio nuevo para ti: ${usd(change.new_price)} (${change.new_price > change.old_price ? 'sube' : 'baja'} ${usd(Math.abs(round2(change.new_price - change.old_price)))}).`,
      url: '/reseller/precios',
      tag,
    };
  }

  const lines = sorted.slice(0, MAX_LISTED_CHANGES).map((change) => `• ${change.name}: ${describeChange(change)}`);
  const rest = sorted.length - MAX_LISTED_CHANGES;
  if (rest > 0) lines.push(`…y ${rest} más. Revisa tu comparativa.`);

  return {
    title: `💲 ${sorted.length} precios reseller ajustados${kind === 'gaming' ? ' en recargas' : ''}`,
    body: lines.join('\n'),
    url: '/reseller/precios',
    tag,
  };
}

function buildRateMessage(previousRate: number | null, currentRate: number): PushMessage {
  const body = previousRate !== null
    ? `Tasa anterior: ${ves(previousRate)} por $1\nTasa nueva: ${ves(currentRate)} por $1 (${currentRate > previousRate ? 'sube' : 'baja'} ${ves(Math.abs(round2(currentRate - previousRate)))}).`
    : `Tasa nueva: ${ves(currentRate)} por cada $1.`;
  return {
    title: '💱 Tasa del día actualizada',
    body,
    url: '/reseller/precios',
    // Mismo tag siempre: si la tasa cambia dos veces, queda solo el aviso más nuevo.
    tag: 'reseller-rate-update',
  };
}

let corsHeaders: Record<string, string> = {};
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
  corsHeaders = corsHeadersFor(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    // Llamada interna de update-usdt-rate: solo puede pedir el aviso de tasa.
    const providedSecret = req.headers.get('x-push-trigger-secret');
    let internalCall = false;
    if (providedSecret) {
      const { data: secretRow } = await admin
        .from('app_settings')
        .select('value')
        .eq('key', 'push_trigger_secret')
        .maybeSingle();
      const accepted = [Deno.env.get('PUSH_TRIGGER_SECRET'), secretRow?.value].filter(Boolean);
      internalCall = accepted.includes(providedSecret);
    }

    const authHeader = req.headers.get('Authorization');
    if (!internalCall && !authHeader) return json({ error: 'No autenticado' }, 401);

    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader ?? '' } } },
    );
    if (!internalCall) {
      const { data: userData, error: userError } = await userClient.auth.getUser();
      if (userError || !userData?.user) return json({ error: 'No autenticado' }, 401);

      const { data: callerRole } = await admin
        .from('user_roles')
        .select('role')
        .eq('user_id', userData.user.id)
        .eq('role', 'admin')
        .maybeSingle();
      if (!callerRole) return json({ error: 'Solo un administrador puede enviar este aviso' }, 403);
    }

    const payload = await req.json().catch(() => ({}));
    const kind = typeof payload?.kind === 'string' ? payload.kind : null;
    if (internalCall && kind !== 'rate') return json({ error: 'No autorizado' }, 403);

    // user_id -> mensaje a mandarle. Se arma distinto según el tipo de aviso.
    const messages = new Map<string, PushMessage>();

    if (kind === 'rate') {
      const previousRate = toAmount(payload?.previousRate);
      const currentRate = await getUsdVesRate();
      if (currentRate === null) return json({ error: 'No hay una tasa cargada' }, 400);
      if (previousRate !== null && round2(previousRate) === round2(currentRate)) {
        return json({ sent: 0, reason: 'la tasa no cambió' });
      }
      await admin
        .from('app_settings')
        .upsert(
          { key: 'usd_ves_rate_notified', value: round2(currentRate).toFixed(2), updated_at: new Date().toISOString() },
          { onConflict: 'key' },
        );
      const message = buildRateMessage(previousRate, currentRate);
      for (const id of await resellerIdsAmong(null)) messages.set(id, message);
    } else if ((kind === 'streaming' || kind === 'gaming') && Array.isArray(payload?.changes)) {
      const changes = parseChanges(payload.changes);
      if (changes.length === 0) return json({ sent: 0, reason: 'sin cambios' });

      const names = await productNames(kind, changes.map((c) => c.product_id));
      const allowed = new Set(await resellerIdsAmong(changes.flatMap((c) => c.reseller_ids)));

      const changesByReseller = new Map<string, NamedChange[]>();
      for (const change of changes) {
        const name = names.get(change.product_id);
        if (!name) continue;
        for (const resellerId of change.reseller_ids) {
          if (!allowed.has(resellerId)) continue;
          const list = changesByReseller.get(resellerId) ?? [];
          list.push({ name, old_price: change.old_price, new_price: change.new_price });
          changesByReseller.set(resellerId, list);
        }
      }
      for (const [resellerId, list] of changesByReseller) {
        messages.set(resellerId, buildPriceMessage(kind, list));
      }
    } else {
      const requestedResellerIds = Array.isArray(payload?.resellerIds)
        ? payload.resellerIds.filter((id: unknown) => typeof id === 'string')
        : null;
      if (requestedResellerIds && requestedResellerIds.length === 0) {
        return json({ sent: 0, reason: 'sin destinatarios' });
      }
      const message: PushMessage = {
        title: '💲 Tus precios de reseller cambiaron',
        body: 'Ajustamos los precios que te configuramos. Revisa tu comparativa y actualiza tus precios de venta.',
        url: '/reseller/precios',
        tag: 'reseller-price-update',
      };
      for (const id of await resellerIdsAmong(requestedResellerIds)) messages.set(id, message);
    }

    if (messages.size === 0) return json({ sent: 0, reason: 'sin resellers' });

    const { data: subs } = await admin
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth')
      .in('user_id', Array.from(messages.keys()));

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
        const message = messages.get(s.user_id);
        if (!message) return;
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
