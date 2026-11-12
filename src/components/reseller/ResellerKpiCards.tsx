import { formatMoney } from './resellerUtils';

interface ResellerKpiCardsProps {
  totalSold: number;
  totalProfit: number;
  pricedCount: number;
  unpricedCount: number;
  dueSoonCount: number;
  pendingCount: number;
  /** Lleva a la lista filtrada por las ventas que todavía no tienen precio. */
  onShowUnpriced?: () => void;
}

export const RESELLER_CARD =
  'rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12]';

/**
 * 4 cifras del panel de reseller, con el mismo estilo sobrio del panel de
 * admin: el color va solo en el número que importa.
 */
export function ResellerKpiCards({
  totalSold,
  totalProfit,
  pricedCount,
  unpricedCount,
  dueSoonCount,
  pendingCount,
  onShowUnpriced,
}: ResellerKpiCardsProps) {
  const marginPercent = totalSold > 0 ? Math.round((totalProfit / totalSold) * 100) : 0;
  const label = 'text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]';
  const value = 'mt-1 font-display text-[21px] font-bold leading-tight tabular-nums sm:text-2xl';
  const hint = 'mt-0.5 text-xs text-[#98a1b3]';

  return (
    <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 lg:grid-cols-4">
      <div className={`${RESELLER_CARD} px-4 py-3.5`}>
        <p className={label}>Total vendido</p>
        <p className={`${value} text-white`}>{formatMoney(totalSold)}</p>
        <p className={hint}>
          {pricedCount} {pricedCount === 1 ? 'venta con precio' : 'ventas con precio'}
        </p>
      </div>

      <div className={`${RESELLER_CARD} border-emerald-400/30 bg-[radial-gradient(120%_80%_at_0_0,rgba(74,222,128,0.10),transparent_60%)] px-4 py-3.5`}>
        <p className={label}>Tu ganancia</p>
        <p className={`${value} ${totalProfit < 0 ? 'text-[#f87171]' : 'text-emerald-400'}`}>
          {totalProfit < 0 ? '-' : ''}{formatMoney(totalProfit)}
        </p>
        {unpricedCount > 0 ? (
          <button
            type="button"
            onClick={onShowUnpriced}
            className="mt-0.5 text-left text-xs font-semibold text-[#f5b041] hover:underline"
          >
            {unpricedCount} sin precio →
          </button>
        ) : (
          <p className={hint}>Margen {marginPercent}%</p>
        )}
      </div>

      <div className={`${RESELLER_CARD} px-4 py-3.5`}>
        <p className={label}>Por renovar</p>
        <p className={`${value} ${dueSoonCount > 0 ? 'text-[#f5b041]' : 'text-white'}`}>{dueSoonCount}</p>
        <p className={hint}>Próximos 7 días</p>
      </div>

      <div className={`${RESELLER_CARD} px-4 py-3.5`}>
        <p className={label}>Pendientes</p>
        <p className={`${value} ${pendingCount > 0 ? 'text-[#5aaeff]' : 'text-white'}`}>{pendingCount}</p>
        <p className={hint}>Esperando confirmación</p>
      </div>
    </div>
  );
}
