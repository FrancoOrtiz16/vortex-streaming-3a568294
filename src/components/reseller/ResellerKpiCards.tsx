import { AlertTriangle, Clock, DollarSign, TrendingUp } from 'lucide-react';
import { formatMoney } from './resellerUtils';

interface ResellerKpiCardsProps {
  totalSold: number;
  totalProfit: number;
  pricedCount: number;
  unpricedCount: number;
  dueSoonCount: number;
  pendingCount: number;
}

/**
 * Bento de 4 KPIs del panel de reseller.
 * Paleta alineada con las tarjetas de admin: oro / verde / rojo / azul.
 */
export function ResellerKpiCards({
  totalSold,
  totalProfit,
  pricedCount,
  unpricedCount,
  dueSoonCount,
  pendingCount,
}: ResellerKpiCardsProps) {
  const marginPercent = totalSold > 0 ? Math.round((totalProfit / totalSold) * 100) : 0;

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {/* Total vendido */}
      <div className="relative overflow-hidden rounded-3xl border border-[#F59E0B] bg-[linear-gradient(135deg,#332411,#3d2b12)] p-3 sm:p-4">
        <div className="mb-2 flex items-start justify-between gap-2 sm:mb-3">
          <p className="text-[10px] uppercase leading-tight tracking-[0.3em] text-[#f0c37a] sm:text-[11px]">
            Total vendido
          </p>
          <DollarSign className="h-3.5 w-3.5 flex-shrink-0 text-[#F59E0B]/70" aria-hidden="true" />
        </div>
        <p className="text-xl font-bold text-[#FBBF24] sm:text-2xl">{formatMoney(totalSold)}</p>
        <p className="mt-1 text-[10px] text-[#f0c37a]/70 sm:text-[11px]">
          {pricedCount} {pricedCount === 1 ? 'venta con precio' : 'ventas con precio'}
        </p>
      </div>

      {/* Ganancia */}
      <div className="relative overflow-hidden rounded-3xl border border-[#22C55E] bg-[linear-gradient(135deg,#0f2a1a,#133620)] p-3 sm:p-4">
        <div className="mb-2 flex items-start justify-between gap-2 sm:mb-3">
          <p className="text-[10px] uppercase leading-tight tracking-[0.3em] text-[#86e0a8] sm:text-[11px]">
            Tu ganancia
          </p>
          <TrendingUp className="h-3.5 w-3.5 flex-shrink-0 text-[#22C55E]/70" aria-hidden="true" />
        </div>
        <p className={`text-xl font-bold sm:text-2xl ${totalProfit < 0 ? 'text-[#F87171]' : 'text-[#4ADE80]'}`}>
          {totalProfit < 0 ? '-' : ''}{formatMoney(totalProfit)}
        </p>
        <p className="mt-1 text-[10px] text-[#86e0a8]/70 sm:text-[11px]">
          {unpricedCount > 0 ? `${unpricedCount} sin precio de venta` : `Margen ${marginPercent}%`}
        </p>
      </div>

      {/* Por renovar */}
      <div className="relative overflow-hidden rounded-3xl border border-[#EF4444] bg-[linear-gradient(135deg,#331013,#3d151a)] p-3 sm:p-4">
        <div className="mb-2 flex items-start justify-between gap-2 sm:mb-3">
          <p className="text-[10px] uppercase leading-tight tracking-[0.3em] text-[#f0a1a1] sm:text-[11px]">
            Por renovar
          </p>
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 text-[#EF4444]/70" aria-hidden="true" />
        </div>
        <p className="text-xl font-bold text-[#F87171] sm:text-2xl">{dueSoonCount}</p>
        <p className="mt-1 text-[10px] text-[#f0a1a1]/70 sm:text-[11px]">En los próximos 7 días</p>
      </div>

      {/* Pendientes */}
      <div className="relative overflow-hidden rounded-3xl border border-[#3B82F6] bg-[linear-gradient(135deg,#0f1f3a,#14284a)] p-3 sm:p-4">
        <div className="mb-2 flex items-start justify-between gap-2 sm:mb-3">
          <p className="text-[10px] uppercase leading-tight tracking-[0.3em] text-[#7cb3ff] sm:text-[11px]">
            Pendientes
          </p>
          <Clock className="h-3.5 w-3.5 flex-shrink-0 text-[#3B82F6]/70" aria-hidden="true" />
        </div>
        <p className="text-xl font-bold text-[#60A5FA] sm:text-2xl">{pendingCount}</p>
        <p className="mt-1 text-[10px] text-[#7cb3ff]/70 sm:text-[11px]">Esperando confirmación</p>
      </div>
    </div>
  );
}
