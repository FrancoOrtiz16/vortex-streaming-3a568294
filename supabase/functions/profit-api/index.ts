// API de solo lectura con la ganancia del negocio, para la billetera web del
// dueño. Devuelve dos cosas:
//
// - `ganancia_real`: el MISMO número de la tarjeta "Ganancia real" del panel
//   de Ventas (suscripciones activas ahora mismo − costo de cuentas activas
//   + gaming del mes). Es una foto: sube y baja con las suscripciones
//   activas, así que no sirve para acumular saldo.
// - `wallet`: saldo inicial + una venta por cada suscripción NUEVA o pedido
//   gaming aprobado después de ese saldo, con su ganancia. El saldo inicial
//   es la "Ganancia real" congelada la primera vez que se llamó la API
//   (app_settings 'profit_api_opening_balance'): ya incluye todo lo vendido
//   hasta ese momento, así que las ventas anteriores no se vuelven a sumar.
//   Las renovaciones no suman nunca: el dueño cuenta la ganancia de un
//   servicio una sola vez, al venderlo. `wallet.balance` = saldo inicial +
//   ventas con costo ya cargado; cada venta trae un `id` estable.
//
// El cálculo de precios y costos es el de profitCore.ts, compartido con el
// panel, para que los dos nunca den números distintos por reglas distintas.
//
// Ruta extra para CashSync (la billetera): `GET …/profit-api/api/cashsync/
// daily-sales?from=AAAA-MM-DD&to=AAAA-MM-DD` devuelve la ganancia de cada día
// (hora de Venezuela) en el formato que pide CashSync. En CashSync, la "URL
// de tu tienda" es la URL de esta función, no la de la web (lovable.app es
// una SPA estática y responde HTML en cualquier ruta).
//
// Acceso: `Authorization: Bearer <PROFIT_API_KEY>` (secreto de la función).
// Parámetros opcionales: `?month=YYYY-MM` (mes de `ganancia_real`, por
// defecto el actual en hora de Venezuela) y `?since=<ISO>` (solo lista las
// ventas aprobadas desde esa fecha; el saldo sigue siendo el total).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import {
  APPROVED_GAMING_STATUSES,
  APPROVED_SALES_STATUSES,
  computeBusinessProfit,
  getActiveProviderCostTotal,
  getSubscriptionProviderCost,
  getSubscriptionValue,
  summarizeGamingSales,
  sumGamingEntriesInRange,
  type ComboItemEntry,
  type ComboSubscriptionCost,
  type GamingCostRow,
  type GamingOrderRow,
  type ProviderCostEntry,
} from '../_shared/profitCore.ts';

declare const Deno: any;

// Venezuela no tiene horario de verano: UTC-4 fijo, igual que el panel
// (que usa la hora local del navegador del admin).
const CARACAS_OFFSET_HOURS = 4;
const PAGE_SIZE = 1000;
const IN_CHUNK = 200;

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);

function corsHeadersFor(req: Request): Record<string, string> {
  // La billetera idealmente llama desde su backend (la clave no debe quedar
  // en el navegador). Si igual la llama desde el navegador, su dominio va en
  // PROFIT_API_ALLOWED_ORIGINS (separados por coma).
  const allowed = String(Deno.env.get('PROFIT_API_ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const origin = req.headers.get('origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const CASHSYNC_PATH = '/api/cashsync/daily-sales';
// Para empezar de cero con otro saldo inicial: borrar esta fila de
// app_settings; la próxima llamada congela la Ganancia real de ese momento.
const OPENING_KEY = 'profit_api_opening_balance';

interface OpeningBalance {
  amount: number;
  /** Momento en que se congeló: solo cuentan las ventas posteriores. */
  frozen_at: string;
  /** Día (hora de Venezuela) en que CashSync lo registra. */
  date: string;
}

async function getOrFreezeOpeningBalance(currentProfit: number): Promise<OpeningBalance> {
  const read = async (): Promise<OpeningBalance | null> => {
    const { data, error } = await admin.from('app_settings').select('value').eq('key', OPENING_KEY).maybeSingle();
    if (error) throw error;
    return data?.value ? (JSON.parse(data.value) as OpeningBalance) : null;
  };
  const existing = await read();
  if (existing) return existing;

  const now = new Date().toISOString();
  const opening: OpeningBalance = { amount: round2(currentProfit), frozen_at: now, date: caracasDateKey(now) };
  // ignoreDuplicates: si dos llamadas llegan juntas, gana la primera y las
  // dos devuelven el mismo valor (se relee después de insertar).
  const { error } = await admin
    .from('app_settings')
    .upsert({ key: OPENING_KEY, value: JSON.stringify(opening), updated_at: now }, { onConflict: 'key', ignoreDuplicates: true });
  if (error) throw error;
  return (await read()) ?? opening;
}
const CASHSYNC_MAX_DAYS = 400;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Fecha AAAA-MM-DD en hora de Venezuela de un timestamp ISO. */
function caracasDateKey(iso: string): string {
  return new Date(new Date(iso).getTime() - CARACAS_OFFSET_HOURS * 3600 * 1000).toISOString().slice(0, 10);
}

/** Días AAAA-MM-DD de from a to (ambos incluidos), o null si el rango no es válido. */
function listDays(from: string, to: string): string[] | null {
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return null;
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return null;
  if (start.toISOString().slice(0, 10) !== from || end.toISOString().slice(0, 10) !== to) return null;
  const days: string[] = [];
  for (const d = start; d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push(d.toISOString().slice(0, 10));
    if (days.length > CASHSYNC_MAX_DAYS) return null;
  }
  return days;
}

function getCaracasMonthRange(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number);
  return {
    startDate: new Date(Date.UTC(year, month - 1, 1, CARACAS_OFFSET_HOURS)),
    endDate: new Date(Date.UTC(year, month, 1, CARACAS_OFFSET_HOURS)),
  };
}

function currentCaracasMonthKey(): string {
  const now = new Date(Date.now() - CARACAS_OFFSET_HOURS * 3600 * 1000);
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

// PostgREST corta en 1000 filas por respuesta: se pagina para no perder ventas.
async function fetchAll<T>(build: () => any): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await build().range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...((data as T[]) ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

async function fetchByIds<T>(ids: string[], fetchChunk: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK) rows.push(...(await fetchChunk(ids.slice(i, i + IN_CHUNK))));
  return rows;
}

interface SubscriptionRow {
  id: string;
  user_id: string;
  service_name: string;
  service_id: string | null;
  status: string;
  custom_price: number | null;
  is_trial: boolean | null;
}

interface SalePaymentRow {
  id: string;
  subscription_id: string;
  amount: number;
  created_at: string;
  is_renewal: boolean | null;
  merchant_payment_id: string | null;
}

Deno.serve(async (req: Request) => {
  const cors = corsHeadersFor(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'GET') return json({ error: 'Método no permitido' }, 405);

  const apiKey = Deno.env.get('PROFIT_API_KEY');
  if (!apiKey) return json({ error: 'PROFIT_API_KEY no está configurada' }, 500);
  const provided = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!provided || !timingSafeEqual(provided, apiKey)) return json({ error: 'No autorizado' }, 401);

  const url = new URL(req.url);
  const isCashSync = url.pathname.endsWith(CASHSYNC_PATH);
  const cashSyncDays = isCashSync
    ? listDays(url.searchParams.get('from') ?? '', url.searchParams.get('to') ?? '')
    : null;
  if (isCashSync && !cashSyncDays) {
    return json({ error: `from y to deben ser fechas AAAA-MM-DD, from <= to, máximo ${CASHSYNC_MAX_DAYS} días` }, 400);
  }
  const monthParam = url.searchParams.get('month');
  if (monthParam && !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)) {
    return json({ error: 'month debe tener formato YYYY-MM' }, 400);
  }
  const month = monthParam ?? currentCaracasMonthKey();
  const sinceParam = url.searchParams.get('since');
  const since = sinceParam ? new Date(sinceParam) : null;
  if (since && Number.isNaN(since.getTime())) return json({ error: 'since debe ser una fecha ISO válida' }, 400);

  try {
    const [
      activeSubs,
      services,
      providerCosts,
      resellerPrices,
      comboItems,
      gamingOrders,
      gamingCosts,
      salePayments,
    ] = await Promise.all([
      // Mismo filtro que useSalesData.ts (pruebas gratuitas no son ventas).
      fetchAll<SubscriptionRow>(() => admin.from('subscriptions')
        .select('id, user_id, service_name, service_id, status, custom_price, is_trial')
        .in('status', [...APPROVED_SALES_STATUSES]).eq('is_trial', false).order('id')),
      fetchAll<{ id: string; name: string; price: number }>(() => admin.from('services').select('id, name, price').order('id')),
      fetchAll<ProviderCostEntry>(() => admin.from('provider_costs')
        .select('id, service_name, cost_per_account, cost_per_profile, profiles_per_account, tipo, is_active, service_id, linked_subscription_id, account_email, inventory_profile_id, provider_account_id')
        .order('id')),
      fetchAll<{ reseller_id: string; service_id: string; custom_price: number | null }>(() => admin.from('reseller_prices')
        .select('reseller_id, service_id, custom_price').order('reseller_id').order('service_id')),
      fetchAll<ComboItemEntry>(() => admin.from('combo_items').select('combo_service_id, included_service_id')
        .order('combo_service_id').order('included_service_id')),
      fetchAll<GamingOrderRow>(() => admin.from('gaming_topup_orders')
        .select('id, unit_price, custom_price, quantity, created_at')
        .in('status', [...APPROVED_GAMING_STATUSES]).order('id')),
      fetchAll<GamingCostRow>(() => admin.from('gaming_provider_costs')
        .select('linked_order_id, cost_per_unit').not('linked_order_id', 'is', null).order('linked_order_id')),
      // Una venta de streaming = un pago aprobado (alta o renovación). Los
      // pagos gaming también dejan fila acá (gaming_order_id): se excluyen
      // porque esas ventas salen de gaming_topup_orders, como en el panel.
      fetchAll<SalePaymentRow>(() => admin.from('payment_history')
        .select('id, subscription_id, amount, created_at, is_renewal, merchant_payment_id')
        .eq('status', 'approved').not('subscription_id', 'is', null).is('gaming_order_id', null)
        .order('created_at').order('id')),
    ]);

    // ── Lookups de precios (mismos mapas que arma useSalesData.ts) ──
    const servicePrices: Record<string, number> = {};
    const servicePricesById: Record<string, number> = {};
    const serviceNameById: Record<string, string> = {};
    services.forEach((s) => {
      servicePrices[s.name.toLowerCase()] = s.price;
      servicePricesById[s.id] = s.price;
      serviceNameById[s.id] = s.name;
    });
    const resellerPriceMap: Record<string, number> = {};
    resellerPrices.forEach((rp) => {
      if (rp.custom_price !== null && rp.custom_price !== undefined) {
        resellerPriceMap[`${rp.reseller_id}::${rp.service_id}`] = Number(rp.custom_price);
      }
    });

    // ── Ganancia real (tarjeta del panel) ──
    const streamingRevenue = activeSubs.reduce(
      (sum, sub) => sum + getSubscriptionValue(sub, servicePricesById, servicePrices, resellerPriceMap),
      0,
    );
    const streaming = { revenue: streamingRevenue, providerCost: getActiveProviderCostTotal(providerCosts) };
    const gamingSummary = summarizeGamingSales(gamingOrders, gamingCosts);
    const { startDate, endDate } = getCaracasMonthRange(month);
    const gamingMonth = sumGamingEntriesInRange(gamingSummary.entries, startDate, endDate);
    const business = computeBusinessProfit(streaming, gamingMonth);

    // ── Billetera: una venta por pago aprobado ──
    const saleSubIds = [...new Set(salePayments.map((p) => p.subscription_id))];
    const saleSubs = await fetchByIds<{ id: string; service_id: string | null }>(saleSubIds, async (chunk) => {
      const { data, error } = await admin.from('subscriptions').select('id, service_id').in('id', chunk);
      if (error) throw error;
      return data ?? [];
    });
    const subById = new Map(saleSubs.map((s) => [s.id, s]));

    // Correos de cuenta descifrados: necesarios para el costo de ventas en
    // cuentas compartidas (tipo='account'). Si la función SQL todavía no
    // se creó, esas ventas quedan como costo pendiente en vez de fallar.
    const decryptedEmailById: Record<string, string> = {};
    const warnings: string[] = [];
    try {
      const emailRows = await fetchByIds<{ id: string; credential_email: string | null }>(saleSubIds, async (chunk) => {
        const { data, error } = await admin.rpc('profit_api_subscription_emails', { _subscription_ids: chunk });
        if (error) throw error;
        return data ?? [];
      });
      emailRows.forEach((row) => {
        if (row?.id && row?.credential_email) decryptedEmailById[row.id] = String(row.credential_email).trim().toLowerCase();
      });
    } catch (err) {
      console.error('[profit-api] profit_api_subscription_emails falló:', err);
      warnings.push('No se pudieron descifrar los correos de cuenta (¿falta correr la migración profit_api?); las ventas en cuentas compartidas quedan con costo pendiente.');
    }

    const comboCostBySub = new Map<string, ComboSubscriptionCost>();
    const snapshotByPaymentAndSub = new Map<string, { cost: number | null; componentCount: number }>();
    try {
      const comboCosts = await fetchByIds<ComboSubscriptionCost>(saleSubIds, async (chunk) => {
        const { data, error } = await admin.rpc('admin_combo_subscription_costs', { p_subscription_ids: chunk });
        if (error) throw error;
        return data ?? [];
      });
      comboCosts.forEach((combo) => comboCostBySub.set(combo.subscription_id, combo));

      const comboPaymentIds = [...new Set(salePayments.flatMap((payment) =>
        payment.merchant_payment_id && comboCostBySub.has(payment.subscription_id) ? [payment.merchant_payment_id] : []
      ))];
      type CostSnapshot = { payment_id: string; subscription_id: string; cost_usd: number | null; components: unknown[] };
      const snapshots = await fetchByIds<CostSnapshot>(comboPaymentIds, async (chunk) => {
        const { data, error } = await admin.from('automatic_delivery_costs')
          .select('payment_id, subscription_id, cost_usd, components').in('payment_id', chunk);
        if (error) throw error;
        return data ?? [];
      });
      snapshots.forEach((snapshot) => snapshotByPaymentAndSub.set(
        snapshot.payment_id + ':' + snapshot.subscription_id,
        { cost: snapshot.cost_usd, componentCount: snapshot.components.length },
      ));
    } catch (error) {
      console.error('[profit-api] No se pudieron cargar costos por perfil de combos:', error);
      warnings.push('No se pudieron cargar todos los costos de los perfiles de combos.');
    }

    type FrozenMargin = { payment_id: string; revenue_usd: number | null; cost_usd: number | null; sold_at: string };
    const frozenMargins = new Map<string, FrozenMargin>();
    try {
      const receipts = await fetchByIds<FrozenMargin>(salePayments.map((sale) => sale.id), async (chunk) => {
        const { data, error } = await admin.from('streaming_sale_margins')
          .select('payment_id, revenue_usd, cost_usd, sold_at').in('payment_id', chunk);
        if (error) throw error;
        return data ?? [];
      });
      receipts.forEach((margin) => frozenMargins.set(margin.payment_id, margin));
    } catch (error) {
      console.error('[profit-api] No se pudieron consultar márgenes guardados:', error);
      warnings.push('No se pudieron consultar los márgenes registrados por pago.');
    }

    type Sale = {
      id: string;
      type: 'subscription' | 'subscription_renewal' | 'gaming';
      source_id: string;
      approved_at: string;
      revenue: number;
      cost: number | null;
      profit: number | null;
      cost_status: 'recorded' | 'pending';
    };

    const sales: Sale[] = [];
    salePayments.forEach((p) => {
      const sub = subById.get(p.subscription_id);
      const combo = comboCostBySub.get(p.subscription_id);
      const snapshot = snapshotByPaymentAndSub.get(p.merchant_payment_id + ':' + p.subscription_id);
      const frozen = frozenMargins.get(p.id);
      const fallbackCost = combo
        ? (snapshot && snapshot.componentCount === combo.component_count ? snapshot.cost : null) ?? combo.cost_usd
        : sub ? getSubscriptionProviderCost(sub, providerCosts, decryptedEmailById, comboItems, serviceNameById) : null;
      const cost = frozen ? (frozen.revenue_usd === null ? null : frozen.cost_usd) : fallbackCost;
      const revenue = frozen ? Number(frozen.revenue_usd ?? 0) : Number(p.amount) || 0;
      sales.push({
        id: `payment:${p.id}`,
        type: p.is_renewal ? 'subscription_renewal' : 'subscription',
        source_id: p.subscription_id,
        approved_at: frozen?.sold_at ?? p.created_at,
        revenue,
        cost,
        profit: cost === null ? null : revenue - cost,
        cost_status: cost === null ? 'pending' : 'recorded',
      });
    });
    gamingSummary.entries.forEach((e) => {
      sales.push({
        id: `gaming:${e.order_id}`,
        type: 'gaming',
        source_id: e.order_id,
        approved_at: e.created_at,
        revenue: e.revenue,
        cost: e.cost_recorded ? e.cost : null,
        profit: e.cost_recorded ? e.revenue - e.cost : null,
        cost_status: e.cost_recorded ? 'recorded' : 'pending',
      });
    });
    sales.sort((a, b) => a.approved_at.localeCompare(b.approved_at) || a.id.localeCompare(b.id));

    // El saldo inicial es siempre la Ganancia real del mes en curso en el
    // momento de congelarlo, aunque esta llamada pida otro `month`.
    const currentMonth = currentCaracasMonthKey();
    let openingProfit = business.profit;
    if (currentMonth !== month) {
      const range = getCaracasMonthRange(currentMonth);
      const gamingCurrent = sumGamingEntriesInRange(gamingSummary.entries, range.startDate, range.endDate);
      openingProfit = computeBusinessProfit(streaming, gamingCurrent).profit;
    }
    const opening = await getOrFreezeOpeningBalance(openingProfit);
    const frozenAt = new Date(opening.frozen_at);

    // Ventas que suman a la billetera: nuevas (no renovaciones) y posteriores
    // al saldo inicial, que ya incluye todo lo anterior.
    const walletSales = sales.filter(
      (s) => s.type !== 'subscription_renewal' && new Date(s.approved_at) > frozenAt,
    );
    const recorded = walletSales.filter((s) => s.cost_status === 'recorded');
    const pending = walletSales.filter((s) => s.cost_status === 'pending');
    const listed = since ? walletSales.filter((s) => new Date(s.approved_at) >= since) : walletSales;

    if (cashSyncDays) {
      // Ganancia del día = suma de las ventas con costo cargado. Las que
      // todavía tienen costo pendiente no suman (no se sabe su ganancia):
      // entran solas en la próxima sincronización de ese día, una vez
      // cargado el costo. Se mandan todos los días del rango, también los
      // de 0, para que CashSync quite un día que ya no tiene ganancia. El
      // saldo inicial va sumado al día en que se congeló.
      const byDay = new Map(cashSyncDays.map((d) => [d, { total: 0, orders: 0 }]));
      const openingDay = byDay.get(opening.date);
      if (openingDay) openingDay.total += opening.amount;
      recorded.forEach((s) => {
        const day = byDay.get(caracasDateKey(s.approved_at));
        if (!day) return;
        day.total += s.profit ?? 0;
        day.orders += 1;
      });
      return json({
        // Los montos del negocio están en USD; CashSync los toma como USDT 1:1.
        currency: 'USDT',
        days: cashSyncDays.map((date) => ({ date, total: round2(byDay.get(date)!.total), orders: byDay.get(date)!.orders })),
      });
    }

    return json({
      currency: 'USD',
      generated_at: new Date().toISOString(),
      ganancia_real: {
        month,
        revenue: round2(business.revenue),
        provider_cost: round2(business.providerCost),
        profit: round2(business.profit),
        margin: round2(business.margin),
        streaming: { revenue: round2(streaming.revenue), provider_cost: round2(streaming.providerCost) },
        gaming: { revenue: round2(gamingMonth.revenue), cost: round2(gamingMonth.cost) },
      },
      wallet: {
        opening_balance: opening,
        balance: round2(opening.amount + recorded.reduce((sum, s) => sum + (s.profit ?? 0), 0)),
        revenue: round2(recorded.reduce((sum, s) => sum + s.revenue, 0)),
        cost: round2(recorded.reduce((sum, s) => sum + (s.cost ?? 0), 0)),
        sales_count: recorded.length,
        pending_cost_count: pending.length,
        pending_cost_revenue: round2(pending.reduce((sum, s) => sum + s.revenue, 0)),
        sales: listed.map((s) => ({
          ...s,
          revenue: round2(s.revenue),
          cost: s.cost === null ? null : round2(s.cost),
          profit: s.profit === null ? null : round2(s.profit),
        })),
      },
      ...(warnings.length > 0 ? { warnings } : {}),
    });
  } catch (err) {
    console.error('[profit-api] Error:', err);
    return json({ error: 'Error calculando la ganancia' }, 500);
  }
});
