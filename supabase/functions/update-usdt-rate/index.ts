// Actualiza sola la tasa de la tienda (app_settings.usd_ves_rate) con el
// precio del USDT en bolívares más un recargo fijo (por defecto +10 Bs).
//
// Fuente: Binance P2P, anuncios de COMPRA de USDT con VES (lo que paga quien
// compra USDT). Se toma la mediana de los primeros 10 anuncios para que un
// anuncio raro no mueva la tasa. Si Binance no responde, se usa el dólar
// paralelo de DolarApi (ve.dolarapi.com), que sigue de cerca al USDT.
//
// La llama pg_cron cada 15 minutos (job `update-usdt-rate`, ver
// supabase/migrations/20261113000000_usdt_rate_auto.sql) con el secreto
// compartido x-push-trigger-secret, y el admin desde Ajustes con su sesión
// ("Actualizar ahora").
//
// Ajustes que lee (app_settings):
//   usd_ves_rate_auto    'true' | 'false'  (sin fila = encendido)
//   usd_ves_rate_offset  recargo en Bs que se suma al USDT (sin fila = 10)
// Ajustes que escribe:
//   usd_ves_rate             la tasa que usa toda la tienda y los triggers
//   usdt_ves_market          el precio del USDT sin el recargo
//   usd_ves_rate_source      'binance' | 'dolarapi'
//   usd_ves_rate_updated_at  fecha ISO de la última lectura correcta
//   usd_ves_rate_last_error  último error (vacío si la última corrida salió bien)
//
// Aviso a resellers: si la tasa sube o baja al menos usd_ves_rate_notify_min
// Bs (1 por defecto) respecto de la última tasa que se les avisó
// (usd_ves_rate_notified), se les manda el push de "Tasa del día
// actualizada" con send-reseller-price-push. Los movimientos de céntimos
// entre corridas no avisan; se van sumando hasta llegar al mínimo.
//
// Protección: si el precio nuevo se aleja más de un 15% de la tasa actual, la
// corrida automática NO lo aplica (puede ser un dato malo de la fuente) y lo
// deja anotado en usd_ves_rate_last_error; "Actualizar ahora" del admin sí lo
// aplica.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/cors.ts';

declare const Deno: any;

const DEFAULT_OFFSET = 10;
const DEFAULT_NOTIFY_MIN = 1;
const MAX_AUTO_JUMP = 0.15;

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);

const round2 = (n: number) => Math.round(n * 100) / 100;

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fromBinance(): Promise<number> {
  const res = await fetchWithTimeout('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ asset: 'USDT', fiat: 'VES', tradeType: 'BUY', page: 1, rows: 10, payTypes: [], publisherType: null }),
  });
  if (!res.ok) throw new Error(`Binance respondió ${res.status}`);
  const body = await res.json();
  const prices = ((body?.data ?? []) as Array<{ adv?: { price?: string } }>)
    .map((row) => parseFloat(row?.adv?.price ?? ''))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (prices.length < 3) throw new Error('Binance devolvió muy pocos anuncios');
  return median(prices);
}

async function fromDolarApi(): Promise<number> {
  const res = await fetchWithTimeout('https://ve.dolarapi.com/v1/dolares/paralelo');
  if (!res.ok) throw new Error(`DolarApi respondió ${res.status}`);
  const body = await res.json();
  const value = Number(body?.promedio);
  if (!Number.isFinite(value) || value <= 0) throw new Error('DolarApi no trajo un precio válido');
  return value;
}

async function readSettings(keys: string[]) {
  const { data } = await admin.from('app_settings').select('key, value').in('key', keys);
  const map: Record<string, string> = {};
  ((data ?? []) as Array<{ key: string; value: string | null }>).forEach((row) => {
    map[row.key] = row.value ?? '';
  });
  return map;
}

async function writeSettings(values: Record<string, string>) {
  const now = new Date().toISOString();
  const rows = Object.entries(values).map(([key, value]) => ({ key, value, updated_at: now }));
  const { error } = await admin.from('app_settings').upsert(rows, { onConflict: 'key' });
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);
}

/** 'cron' con el secreto compartido, 'admin' con la sesión de un admin, o null. */
async function whoCalls(req: Request): Promise<'cron' | 'admin' | null> {
  const secret = req.headers.get('x-push-trigger-secret');
  if (secret) {
    const settings = await readSettings(['push_trigger_secret']);
    const accepted = [Deno.env.get('PUSH_TRIGGER_SECRET'), settings.push_trigger_secret].filter(Boolean);
    if (accepted.includes(secret)) return 'cron';
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData } = await userClient.auth.getUser(authHeader.replace('Bearer ', ''));
  if (!userData?.user) return null;
  const { data: isAdmin } = await userClient.rpc('has_role', { _user_id: userData.user.id, _role: 'admin' });
  return isAdmin === true ? 'admin' : null;
}

Deno.serve(async (req: Request) => {
  const cors = corsHeadersFor(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const caller = await whoCalls(req);
    if (!caller) return json({ error: 'No autorizado' }, 401);

    const settings = await readSettings([
      'usd_ves_rate',
      'usd_ves_rate_auto',
      'usd_ves_rate_offset',
      'usd_ves_rate_notified',
      'usd_ves_rate_notify_min',
      'push_trigger_secret',
    ]);
    const autoOn = (settings.usd_ves_rate_auto ?? 'true').toLowerCase() !== 'false';
    if (caller === 'cron' && !autoOn) return json({ skipped: 'auto apagado' });

    const offsetRaw = parseFloat(settings.usd_ves_rate_offset ?? '');
    const offset = Number.isFinite(offsetRaw) ? offsetRaw : DEFAULT_OFFSET;

    let market: number;
    let source: 'binance' | 'dolarapi';
    try {
      market = await fromBinance();
      source = 'binance';
    } catch (binanceError) {
      try {
        market = await fromDolarApi();
        source = 'dolarapi';
      } catch (fallbackError) {
        const message = `Sin precio: ${(binanceError as Error).message}; ${(fallbackError as Error).message}`;
        await writeSettings({ usd_ves_rate_last_error: message });
        return json({ error: message }, 502);
      }
    }

    market = round2(market);
    const nextRate = round2(market + offset);
    const currentRate = parseFloat(settings.usd_ves_rate ?? '');

    if (caller === 'cron' && Number.isFinite(currentRate) && currentRate > 0) {
      const jump = Math.abs(nextRate - currentRate) / currentRate;
      if (jump > MAX_AUTO_JUMP) {
        const message = `Cambio de ${(jump * 100).toFixed(0)}% (${currentRate} → ${nextRate}): no se aplicó solo. Revísalo y usa "Actualizar ahora".`;
        await writeSettings({ usdt_ves_market: String(market), usd_ves_rate_last_error: message });
        return json({ skipped: message, market, nextRate, currentRate });
      }
    }

    const values: Record<string, string> = {
      usdt_ves_market: String(market),
      usd_ves_rate_source: source,
      usd_ves_rate_updated_at: new Date().toISOString(),
      usd_ves_rate_last_error: '',
    };
    // Solo se reescribe la tasa si cambió: cada cambio llega en vivo a todas
    // las pestañas abiertas de la tienda (CurrencyContext).
    const changed = !Number.isFinite(currentRate) || Math.abs(nextRate - currentRate) >= 0.01;
    if (changed) values.usd_ves_rate = nextRate.toFixed(2);

    // Base del aviso: la última tasa avisada; si nunca se avisó, la que había.
    const notifiedRaw = parseFloat(settings.usd_ves_rate_notified ?? '');
    const notifiedRate = Number.isFinite(notifiedRaw) && notifiedRaw > 0
      ? notifiedRaw
      : Number.isFinite(currentRate) && currentRate > 0 ? currentRate : null;
    if (notifiedRate === null) values.usd_ves_rate_notified = nextRate.toFixed(2);
    await writeSettings(values);

    const minRaw = parseFloat(settings.usd_ves_rate_notify_min ?? '');
    const notifyMin = Number.isFinite(minRaw) && minRaw >= 0 ? minRaw : DEFAULT_NOTIFY_MIN;
    let notified: unknown = null;
    if (notifiedRate !== null && Math.abs(nextRate - notifiedRate) >= Math.max(notifyMin, 0.01)) {
      const secret = Deno.env.get('PUSH_TRIGGER_SECRET') || settings.push_trigger_secret;
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
      try {
        const res = await fetchWithTimeout(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-reseller-price-push`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${serviceKey}`,
            apikey: serviceKey,
            'x-push-trigger-secret': secret ?? '',
          },
          body: JSON.stringify({ kind: 'rate', previousRate: notifiedRate }),
        }, 20000);
        notified = await res.json().catch(() => ({ status: res.status }));
      } catch (error) {
        notified = { error: (error as Error).message };
      }
    }

    return json({ ok: true, source, market, offset, rate: nextRate, previousRate: Number.isFinite(currentRate) ? currentRate : null, changed, notified });
  } catch (error) {
    return json({ error: (error as Error).message }, 500);
  }
});
