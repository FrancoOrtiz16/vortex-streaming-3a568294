interface SalesKpiBentoProps {
  totalRevenue: number;
  totalProviderCost: number;
  realProfit: number;
  margin: number;
  periodMetrics: { revenue: number; providerCost: number; profit: number; margin: number };
  loadingRealSales: boolean;
  selectedMonth: string;
  setSelectedMonth: (value: string) => void;
  monthOptions: Array<{ value: string; label: string }>;
  top3Services: Array<{ name: string; count: number; revenue: number; profit: number }>;
}

export function SalesKpiBento({
  totalRevenue,
  totalProviderCost,
  realProfit,
  margin,
  periodMetrics,
  loadingRealSales,
  selectedMonth,
  setSelectedMonth,
  monthOptions,
  top3Services,
}: SalesKpiBentoProps) {
  const costPercentOfRevenue = totalRevenue > 0 ? (totalProviderCost / totalRevenue) * 100 : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[1.3fr_1fr] grid-rows-2 sm:grid-cols-4 sm:grid-rows-1 gap-3">
        <div className="row-span-2 sm:row-span-1 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-4 flex flex-col justify-center min-w-0">
          <p className="text-[10px] uppercase tracking-[0.2em] text-emerald-300/80 truncate">Ganancia real</p>
          <p className="mt-1 font-semibold text-[22px] sm:text-[20px] text-emerald-400 truncate">${realProfit.toFixed(2)}</p>
          <p className="mt-1 text-[11px] text-emerald-300/70 truncate">Margen {margin.toFixed(1)}%</p>
        </div>
        <div className="rounded-2xl bg-blue-500/10 border border-blue-500/25 p-3 sm:p-4 min-w-0">
          <p className="text-[10px] uppercase tracking-[0.2em] text-blue-300/80 truncate">Ingresos brutos</p>
          <p className="mt-1 font-semibold text-[16px] sm:text-[18px] text-blue-200 truncate">${totalRevenue.toFixed(2)}</p>
          <p className="mt-1 text-[11px] text-blue-300/60 truncate">100% (línea base)</p>
        </div>
        <div className="rounded-2xl bg-red-500/10 border border-red-500/25 p-3 sm:p-4 min-w-0">
          <p className="text-[10px] uppercase tracking-[0.2em] text-red-300/80 truncate">Costos proveedor</p>
          <p className="mt-1 font-semibold text-[16px] sm:text-[18px] text-red-200 truncate">${totalProviderCost.toFixed(2)}</p>
          <p className="mt-1 text-[11px] text-red-300/60 truncate">{costPercentOfRevenue.toFixed(1)}% de los ingresos</p>
        </div>
        <div className="rounded-2xl bg-blue-500/10 border border-blue-500/25 p-3 sm:p-4 min-w-0">
          <p className="text-[10px] uppercase tracking-[0.2em] text-blue-300/80 truncate">Margen</p>
          <p className="mt-1 font-semibold text-[18px] text-blue-200 truncate">{margin.toFixed(1)}%</p>
        </div>
      </div>

      <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4">
        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
          <div className="min-w-0">
            <span className="kpi-label text-muted-foreground">Ventas reales del período</span>
            <p className="text-[11px] text-muted-foreground/70 mt-0.5 truncate">
              Solo ventas nuevas (sin renovaciones)
            </p>
          </div>
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-secondary text-xs border border-border focus:border-primary focus:outline-none flex-shrink-0"
          >
            {monthOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
        {loadingRealSales ? (
          <p className="text-sm text-muted-foreground">Calculando...</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground truncate">Ingresos brutos</p>
              <p className="mt-1 font-semibold text-[16px] text-white truncate">${periodMetrics.revenue.toFixed(2)}</p>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground truncate">Costos proveedor</p>
              <p className="mt-1 font-semibold text-[16px] text-red-400 truncate">${periodMetrics.providerCost.toFixed(2)}</p>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground truncate">Ganancia real</p>
              <p className="mt-1 font-semibold text-[16px] text-emerald-400 truncate">${periodMetrics.profit.toFixed(2)}</p>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground truncate">Margen</p>
              <p className="mt-1 font-semibold text-[16px] text-blue-400 truncate">{periodMetrics.margin.toFixed(1)}%</p>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4">
        <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground mb-3">Top 3 servicios</p>
        {top3Services.length === 0 ? (
          <p className="text-[13px] text-muted-foreground/60">Sin datos</p>
        ) : (
          <div className="space-y-2">
            {top3Services.map((svc, i) => (
              <div key={svc.name} className="flex items-center gap-2.5 min-w-0">
                <span className="text-[11px] text-muted-foreground/50 w-4 flex-shrink-0">{i + 1}</span>
                <span className="text-[12px] text-white font-medium flex-1 min-w-0 truncate">{svc.name}</span>
                <span className="text-[11px] text-muted-foreground/60 flex-shrink-0 whitespace-nowrap">{svc.count} ventas</span>
                <span className="text-[12px] text-emerald-400 font-medium flex-shrink-0 whitespace-nowrap">
                  ${svc.profit.toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
