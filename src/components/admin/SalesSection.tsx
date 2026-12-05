import { useEffect, useCallback, useMemo, useState } from 'react';
import { ChevronDown, Download, Loader2 } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useCurrency } from '@/context/CurrencyContext';
import { isApprovedSalesStatus } from '@/hooks/sales/useSalesData';
import { getPeriodRange } from '@/hooks/sales/useMonthlyMetrics';
import { DAYS, getCurrentWeekRange, getWeekDayLabel } from '@/hooks/sales/useWeeklyTrend';
import { RecentSubscriptionsTable } from './sales/RecentSubscriptionsTable';
import { RecentPayIdDeliveries } from './sales/RecentPayIdDeliveries';
import { useBusinessSummary } from '@/hooks/sales/useBusinessSummary';
import type { SalesSubscription } from '@/hooks/sales/useSalesData';

export function SalesSection() {
  // Cálculos compartidos con el inicio del panel (OverviewSection): una sola
  // fuente para ingresos, costos, ganancia, top 5 y ventas recientes.
  const {
    salesData,
    getProviderCost,
    getSubscriptionValue,
    activeProviderCostsCount,
    monthlyMetrics,
    totalRevenue,
    totalProviderCost,
    totalProfit,
    totalMargin,
    top3Services,
    recentSubscriptions,
    gamingSales,
  } = useBusinessSummary();
  const { convertToVES } = useCurrency();
  const [exporting, setExporting] = useState(false);
  useEffect(() => {
    const channel = supabase.channel('subscriptions-changes');

    const handleSubscriptionRealtime = (payload: unknown) => {
      const eventType = (payload as { eventType?: string }).eventType;
      const newRecord = (payload as { new?: SalesSubscription }).new;
      const oldRecord = (payload as { old?: SalesSubscription }).old;
      if (!salesData.isMountedRef.current) return;

      salesData.setSubscriptions((prev) => {
        // Solo entran/permanecen en "Ventas" las suscripciones ya aprobadas
        // (ver isApprovedSalesStatus) — una pending_approval recién creada no
        // debe aparecer aquí, y una aprobada que luego se cancela/expira debe
        // salir de la lista. Una prueba gratuita (is_trial) tampoco cuenta
        // como venta, aunque esté aprobada (ver query inicial en useSalesData.ts).
        if (eventType === 'INSERT' && newRecord) {
          if (!isApprovedSalesStatus(newRecord.status) || newRecord.is_trial) return prev;
          return [newRecord, ...prev];
        }
        if (eventType === 'UPDATE' && newRecord) {
          const exists = prev.some((sub) => sub.id === newRecord.id);
          if (isApprovedSalesStatus(newRecord.status) && !newRecord.is_trial) {
            return exists
              ? prev.map((sub) => (sub.id === newRecord.id ? newRecord : sub))
              : [newRecord, ...prev];
          }
          return exists ? prev.filter((sub) => sub.id !== newRecord.id) : prev;
        }
        if (eventType === 'DELETE' && oldRecord) {
          return prev.filter((sub) => sub.id !== oldRecord.id);
        }
        return prev;
      });

      salesData.markUpdated();
    };

    const handleServicesOrCostsRealtime = async () => {
      if (!salesData.isMountedRef.current) return;
      await salesData.fetchSubscriptionsAndPrices();
      salesData.markUpdated();
    };

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, handleSubscriptionRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, handleServicesOrCostsRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'provider_costs' }, handleServicesOrCostsRealtime)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [salesData.fetchSubscriptionsAndPrices, salesData.markUpdated]);

  const costSharePercent = useMemo(() => {
    if (totalRevenue <= 0) return 0;
    return Math.min(100, Math.max(0, (totalProviderCost / totalRevenue) * 100));
  }, [totalProviderCost, totalRevenue]);

  const profitSharePercent = useMemo(() => {
    if (totalRevenue <= 0) return 0;
    return Math.max(0, 100 - costSharePercent);
  }, [costSharePercent, totalRevenue]);

  const revenueInBs = useMemo(
    () => convertToVES(totalRevenue),
    [convertToVES, totalRevenue]
  );

  const handleExportExcel = useCallback(async () => {
    setExporting(true);
    try {
      const { startDate, endDate } = getPeriodRange(monthlyMetrics.selectedMonth);
      const periodSubs = salesData.subscriptions.filter((sub) => {
        const created = new Date(sub.created_at);
        return created >= startDate && created < endDate;
      });
      const rows = periodSubs.map((sub) => ({
        id: sub.id,
        client_label: salesData.profileMap.get(sub.user_id) || null,
        user_id: sub.user_id,
        service_name: sub.service_name,
        credential_email: salesData.decryptedEmailById[sub.id] || null,
        next_renewal: sub.proxima_fecha || null,
        created_at: sub.created_at,
        status: sub.status,
        price: getSubscriptionValue(sub as any),
      }));
      // Import dinámico: exceljs es pesado y solo hace falta al exportar.
      const { exportSubscriptionsToExcel } = await import('@/lib/subscriptionExcelExport');
      await exportSubscriptionsToExcel(rows, `ventas-${monthlyMetrics.selectedMonth}.xlsx`);
    } catch (err) {
      console.error('[SalesSection] Error exportando Excel:', err);
      toast.error('No se pudo generar el Excel');
    } finally {
      setExporting(false);
    }
  }, [salesData.subscriptions, salesData.profileMap, salesData.decryptedEmailById, getSubscriptionValue, monthlyMetrics.selectedMonth]);

  // Tendencia por día de la semana actual o del mes elegido, con los totales
  // del período arriba (sin redondear) y las ventas del mes (cantidad,
  // ticket promedio y mezcla streaming / gaming). Mismas reglas que la
  // tendencia semanal: precio vendido y costo clasificado de cada venta.
  const [trendRange, setTrendRange] = useState<'week' | 'month'>('week');
  const rangeStats = useCallback((from: Date, to: Date, labels: string[], labelOf: (d: Date) => string) => {
    const buckets: Record<string, { ventas: number; costos: number }> = {};
    labels.forEach((l) => { buckets[l] = { ventas: 0, costos: 0 }; });
    let streaming = 0;
    let gaming = 0;
    let count = 0;
    let costs = 0;
    salesData.subscriptions.forEach((sub) => {
      const created = new Date(sub.created_at);
      if (created < from || created >= to) return;
      const value = getSubscriptionValue(sub as never);
      const cost = getProviderCost(sub as never) ?? 0;
      const key = labelOf(created);
      if (buckets[key]) { buckets[key].ventas += value; buckets[key].costos += cost; }
      streaming += value;
      costs += cost;
      count += 1;
    });
    gamingSales.entries.forEach((entry) => {
      const created = new Date(entry.created_at);
      if (created < from || created >= to) return;
      const key = labelOf(created);
      if (buckets[key]) { buckets[key].ventas += entry.revenue; buckets[key].costos += entry.cost; }
      gaming += entry.revenue;
      costs += entry.cost;
      count += 1;
    });
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return {
      points: labels.map((l) => ({ day: l, ventas: r2(buckets[l].ventas), costos: r2(buckets[l].costos), ganancia: r2(buckets[l].ventas - buckets[l].costos) })),
      revenue: streaming + gaming,
      cost: costs,
      streaming,
      gaming,
      count,
    };
  }, [salesData.subscriptions, gamingSales.entries, getSubscriptionValue, getProviderCost]);

  const monthStats = useMemo(() => {
    const { startDate, endDate } = getPeriodRange(monthlyMetrics.selectedMonth);
    const daysInMonth = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0).getDate();
    const labels = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));
    return rangeStats(startDate, endDate, labels, (d) => String(d.getDate()));
  }, [rangeStats, monthlyMetrics.selectedMonth]);

  const weekStats = useMemo(() => {
    const { weekStart, weekEnd } = getCurrentWeekRange();
    return rangeStats(weekStart, weekEnd, [...DAYS], (d) => getWeekDayLabel(d));
  }, [rangeStats]);

  const trend = trendRange === 'week' ? weekStats : monthStats;
  const ticket = monthStats.count > 0 ? monthStats.revenue / monthStats.count : 0;
  const topMax = Math.max(1, ...top3Services.map((s) => s.profit));
  const card = 'rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12] p-4 sm:px-[18px]';
  const monthLabel = monthlyMetrics.monthOptions.find((o) => o.value === monthlyMetrics.selectedMonth)?.label ?? '';

  return (
    <div className="space-y-3.5 text-white">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-2xl">Ventas</h2>
          <p className="flex items-center gap-1.5">
            Ingresos, costos y ganancia de todo el negocio.
            <span
              className="inline-grid h-[18px] w-[18px] cursor-help place-items-center rounded-full border border-[#283042] text-[11px] text-[#647086]"
              title="Ingresos y costos: todas las suscripciones activas ahora más las recargas y gift cards gaming del mes elegido. El mes elegido también define el top, las ventas del mes y el Excel."
            >
              ?
            </span>
          </p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <div className="relative min-w-[8rem] flex-1 sm:flex-none">
            <select
              value={monthlyMetrics.selectedMonth}
              onChange={(e) => monthlyMetrics.setSelectedMonth(e.target.value)}
              aria-label="Mes"
              className="h-[38px] w-full appearance-none rounded-[11px] border border-[#283042] bg-white/[0.04] pl-3 pr-8 text-[13px] font-semibold focus:border-[#1a8cff] focus:outline-none sm:w-[190px]"
            >
              {monthlyMetrics.monthOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#647086]" />
          </div>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting}
            className="inline-flex h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[11px] border border-[#283042] bg-white/[0.03] px-3.5 text-[13px] font-semibold hover:bg-white/[0.07] disabled:opacity-60"
          >
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Excel
          </button>
          <RecentPayIdDeliveries />
        </div>
      </div>

      {/* Cifras */}
      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 lg:grid-cols-4">
        <div className={card}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Ingresos</p>
          <p className="mt-1 font-display text-[21px] font-bold leading-tight tnum sm:text-[26px]">${totalRevenue.toFixed(2)}</p>
          <p className="truncate text-xs text-[#98a1b3]">{revenueInBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.</p>
        </div>
        <div className={card}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Costo de proveedor</p>
          <p className="mt-1 font-display text-[21px] font-bold leading-tight text-[#f87171] tnum sm:text-[26px]">${totalProviderCost.toFixed(2)}</p>
          <p className="truncate text-xs text-[#98a1b3]">{activeProviderCostsCount} servicios activos</p>
        </div>
        <div className={`${card} border-emerald-400/30 bg-[radial-gradient(120%_80%_at_0_0,rgba(74,222,128,0.10),transparent_60%)]`}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Ganancia real</p>
          <p className="mt-1 font-display text-[21px] font-bold leading-tight text-emerald-400 tnum sm:text-[26px]">${totalProfit.toFixed(2)}</p>
          <p className="text-xs text-[#98a1b3]">Margen {totalMargin.toFixed(0)}%</p>
        </div>
        <div className={card}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Ventas del mes</p>
          <p className="mt-1 font-display text-[21px] font-bold leading-tight tnum sm:text-[26px]">{monthStats.count}</p>
          <p className="truncate text-xs text-[#98a1b3]">{monthStats.count > 0 ? `Ticket promedio $${ticket.toFixed(2)}` : 'Sin ventas este mes'}</p>
        </div>
      </div>

      <div className={`${card} py-3`}>
        <div className="flex h-2 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="h-full" style={{ width: `${costSharePercent}%`, background: 'linear-gradient(90deg, #EF4444, #F87171)' }} />
          <div className="h-full" style={{ width: `${profitSharePercent}%`, background: 'linear-gradient(90deg, #22C55E, #4ADE80)' }} />
        </div>
        <div className="mt-1.5 flex justify-between text-[11px] text-[#647086]">
          <span>Costo {costSharePercent.toFixed(0)}%</span>
          <span>Ganancia {profitSharePercent.toFixed(0)}%</span>
        </div>
      </div>

      <div className="grid gap-3.5 xl:grid-cols-[1.5fr_1fr]">
        {/* Tendencia */}
        <div className={`${card} flex flex-col`}>
          <div className="flex items-center gap-2">
            <h3 className="font-display text-[15px] font-semibold">Tendencia</h3>
            <div className="ml-auto inline-flex rounded-full border border-[#283042] p-0.5">
              {([['week', 'Esta semana'], ['month', 'Este mes']] as const).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTrendRange(value)}
                  className={`h-[26px] rounded-full px-2.5 text-xs font-semibold transition ${trendRange === value ? 'bg-[#2563eb] text-white' : 'text-[#98a1b3] hover:text-white'}`}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2">
            {[
              { label: 'Ingresos', value: trend.revenue, cls: 'text-white' },
              { label: 'Costos', value: trend.cost, cls: 'text-[#f87171]' },
              { label: 'Ganancia', value: trend.revenue - trend.cost, cls: 'text-emerald-400' },
            ].map((t) => (
              <div key={t.label} className="rounded-xl border border-[#1c2230] px-2.5 py-2">
                <p className="text-[10.5px] text-[#647086]">{t.label}</p>
                <p className={`font-display text-[15px] font-bold tnum ${t.cls}`}>${t.value.toFixed(2)}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 min-h-[220px] w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend.points} margin={{ top: 4, right: 4, left: -20, bottom: 0 }} barGap={trendRange === 'week' ? 4 : 1}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.35)' }} axisLine={false} tickLine={false} interval={trendRange === 'week' ? 0 : 'preserveStartEnd'} />
                <YAxis tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.35)' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ background: '#0f131b', border: '1px solid #283042', borderRadius: '12px', fontSize: '12px' }}
                  labelStyle={{ color: 'rgba(255,255,255,0.6)' }}
                  cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                  labelFormatter={(label: string) => (trendRange === 'week' ? label : `${label} de ${monthLabel}`)}
                  formatter={(value: number, name: string) => [
                    '$' + Number(value).toFixed(2),
                    name === 'ventas' ? 'Ingresos' : name === 'costos' ? 'Costos' : 'Ganancia',
                  ]}
                />
                <Bar dataKey="ventas" fill="#3B82F6" radius={[4, 4, 0, 0]} maxBarSize={trendRange === 'week' ? 16 : 7} />
                <Bar dataKey="costos" fill="#EF4444" radius={[4, 4, 0, 0]} maxBarSize={trendRange === 'week' ? 16 : 7} />
                <Bar dataKey="ganancia" fill="#22C55E" radius={[4, 4, 0, 0]} maxBarSize={trendRange === 'week' ? 16 : 7} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-[#98a1b3]">
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#3B82F6]" />Ingresos</span>
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#EF4444]" />Costos</span>
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#22C55E]" />Ganancia</span>
          </div>
        </div>

        {/* Top del mes y mezcla */}
        <div className={card}>
          <h3 className="flex items-center gap-2 font-display text-[15px] font-semibold">
            Top del mes <span className="ml-auto font-sans text-xs font-medium text-[#647086]">por ganancia</span>
          </h3>
          {top3Services.length === 0 ? (
            <p className="mt-3 text-sm text-[#98a1b3]">Sin ventas este mes.</p>
          ) : (
            top3Services.map((svc) => (
              <div key={svc.name} className="mt-3">
                <div className="flex justify-between gap-2 text-[13px]">
                  <span className="truncate font-semibold">{svc.name}</span>
                  <span className="font-bold text-emerald-400 tnum">${svc.profit.toFixed(2)}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                  <i className="block h-full rounded-full bg-gradient-to-r from-[#1a8cff] to-[#5aaeff]" style={{ width: `${Math.max(4, (svc.profit / topMax) * 100)}%` }} />
                </div>
                <p className="mt-1 text-[11px] text-[#647086]">{svc.count} venta{svc.count === 1 ? '' : 's'} · ${svc.revenue.toFixed(2)} facturado</p>
              </div>
            ))
          )}
          <div className="mt-4 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5">
            <div className="rounded-xl border border-[#1c2230] px-3 py-2">
              <p className="text-[11px] text-[#647086]">Streaming en el mes</p>
              <p className="font-display text-[17px] font-bold tnum">${monthStats.streaming.toFixed(2)}</p>
            </div>
            <div className="rounded-xl border border-[#1c2230] px-3 py-2">
              <p className="text-[11px] text-[#647086]">Gaming en el mes</p>
              <p className="font-display text-[17px] font-bold tnum">${monthStats.gaming.toFixed(2)}</p>
            </div>
          </div>
        </div>
      </div>

      <RecentSubscriptionsTable
        subscriptions={recentSubscriptions}
        profileMap={salesData.profileMap}
        getSubscriptionValue={getSubscriptionValue}
        getProviderCost={getProviderCost}
        promoCodeTextById={salesData.promoCodeTextById}
      />
    </div>
  );
}
