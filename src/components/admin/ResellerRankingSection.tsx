import { ChevronDown, Loader2, Trophy } from 'lucide-react';
import { useResellerRanking, POSITION_MIN_SALES } from '@/hooks/useResellerRanking';

const MEDALS = ['🥇', '🥈', '🥉'];

export function ResellerRankingSection() {
  const { selectedMonth, setSelectedMonth, monthOptions, ranking, topSellers, totalResellers, loading, fetchError, startDayOverride } = useResellerRanking();

  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-4 sm:mb-6">
        <div>
          <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 mb-1">General</p>
          <h2 className="font-display font-bold text-2xl">Ranking de Resellers</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Top 3 del mes por suscripciones nuevas vendidas. Piso por puesto: 1° {POSITION_MIN_SALES[0]} ventas, 2° {POSITION_MIN_SALES[1]}, 3° {POSITION_MIN_SALES[2]}.
          </p>
          <p className="text-[11px] text-muted-foreground/50 mt-2">
            {startDayOverride ? `Este mes cuenta solo las ventas desde el día ${startDayOverride}. ` : ''}Cuenta suscripciones nuevas aprobadas (no renovaciones); un combo suma 1 sola venta. Cada puesto se evalúa contra quien lo ocupa por volumen — si no llega al piso, ese puesto queda sin premio ese mes. El pago en USDT se hace a mano, esto solo calcula quién ganó.
          </p>
        </div>
        <div className="relative flex-shrink-0">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="appearance-none pl-3 pr-8 py-2 rounded-xl bg-[#101216] text-sm border border-white/[0.08] focus:border-primary focus:outline-none w-full sm:w-[180px]"
          >
            {monthOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-muted-foreground absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" /> Cargando ranking...
        </div>
      ) : fetchError ? (
        <div className="text-sm text-destructive py-8 text-center">{fetchError}</div>
      ) : ranking.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.08] bg-[#101216] py-16 text-center">
          <Trophy className="w-8 h-8 text-muted-foreground/40 mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">Todavía ningún reseller vendió este mes.</p>
          <p className="text-xs text-muted-foreground/50 mt-1">{totalResellers} resellers activos en total.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
            {ranking.map((entry) => {
              const won = entry.rewardUsdt > 0;
              const minForPosition = POSITION_MIN_SALES[entry.position - 1];
              return (
                <div
                  key={entry.position}
                  className={`rounded-2xl border p-4 flex flex-col items-center text-center gap-1 ${won ? 'border-white/[0.08] bg-[#101216]' : 'border-white/[0.05] bg-[#101216]/60'}`}
                >
                  <span className={`text-3xl ${won ? '' : 'grayscale opacity-40'}`}>{MEDALS[entry.position - 1]}</span>
                  <p className="font-display font-bold text-lg truncate max-w-full">{entry.displayName}</p>
                  <p className="text-sm text-muted-foreground">{entry.salesCount} ventas nuevas</p>
                  <p className="text-xs text-muted-foreground/60">${(entry.revenue ?? 0).toFixed(2)} facturados</p>
                  {won ? (
                    <p className="mt-2 text-xl font-display font-bold text-[#4ADE80]">{entry.rewardUsdt} USDT</p>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground/50">
                      No llegó al piso de {minForPosition} ventas para este puesto
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {topSellers.length > ranking.length && (
            <div className="rounded-2xl border border-white/[0.08] bg-[#101216] overflow-hidden">
              <p className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground/50 px-4 pt-3 pb-2">
                Resto de resellers con ventas este mes
              </p>
              <table className="w-full text-sm">
                <tbody>
                  {topSellers.slice(ranking.length).map((entry) => (
                    <tr key={entry.position} className="border-t border-white/[0.06]">
                      <td className="px-4 py-2 text-muted-foreground">#{entry.position}</td>
                      <td className="px-4 py-2">{entry.displayName}</td>
                      <td className="px-4 py-2 text-right text-muted-foreground">{entry.salesCount} ventas</td>
                      <td className="px-4 py-2 text-right text-muted-foreground/60">${(entry.revenue ?? 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
