import { ChevronDown, Loader2, Trophy } from 'lucide-react';
import { useResellerRanking, POSITION_MIN_SALES, REWARD_TIERS_USDT, type ResellerRankingEntry } from '@/hooks/useResellerRanking';

const MEDALS = ['🥇', '🥈', '🥉'];

/**
 * Ranking mensual de resellers visible para los propios resellers (página
 * /reseller/ranking). Usa el mismo hook que el panel admin (Ranking de
 * Resellers); la base solo le devuelve nombre, puesto y cantidad de
 * ventas — nunca lo facturado.
 */
export function ResellerRankingCard() {
  const { selectedMonth, setSelectedMonth, monthOptions, ranking, topSellers, myEntry, loading, fetchError, startDayOverride } =
    useResellerRanking({ channelName: 'reseller-ranking', countResellers: false, silentErrors: true });

  const myOutsideTop = myEntry && !topSellers.some((entry) => entry.isMe) ? myEntry : null;
  const nextFloor = POSITION_MIN_SALES[POSITION_MIN_SALES.length - 1];
  const isCurrentMonth = selectedMonth === monthOptions[0]?.value;

  return (
    <section className="rounded-3xl border border-white/[0.07] bg-[#0b0d14] p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-[0.35em] text-[#FBBF24] sm:text-[11px]">Ranking de resellers</p>
          <p className="mt-1.5 text-xs text-slate-400 sm:text-sm">
            Premios del mes: 🥇 {REWARD_TIERS_USDT[0]} USDT ({POSITION_MIN_SALES[0]}+ ventas) · 🥈 {REWARD_TIERS_USDT[1]} USDT (
            {POSITION_MIN_SALES[1]}+) · 🥉 {REWARD_TIERS_USDT[2]} USDT ({POSITION_MIN_SALES[2]}+)
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {startDayOverride ? `Este mes cuenta desde el día ${startDayOverride}. ` : ''}Cuentan suscripciones nuevas aprobadas
            (no renovaciones); un combo suma 1 venta.
          </p>
        </div>
        <div className="relative flex-shrink-0">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Mes del ranking"
            className="w-full appearance-none rounded-2xl border border-white/10 bg-white/5 py-2 pl-3 pr-8 text-xs text-white focus:border-primary focus:outline-none sm:w-[170px]"
          >
            {monthOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        </div>
      </div>

      {fetchError ? (
        <p className="py-8 text-center text-sm text-slate-400">No se pudo cargar el ranking. Probá de nuevo en unos minutos.</p>
      ) : loading ? (
        <div className="flex items-center justify-center py-8 text-sm text-slate-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando ranking...
        </div>
      ) : ranking.length === 0 ? (
        <div className="py-8 text-center">
          <Trophy className="mx-auto mb-2 h-7 w-7 text-slate-600" />
          <p className="text-sm text-slate-400">Todavía nadie vendió este mes. ¡El primer puesto está libre!</p>
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {ranking.map((entry) => (
              <PodiumCard key={entry.position} entry={entry} isCurrentMonth={isCurrentMonth} />
            ))}
          </div>

          {(topSellers.length > ranking.length || myOutsideTop) && (
            <ul className="mt-3 divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07]">
              {topSellers.slice(ranking.length).map((entry) => (
                <RankingRow key={entry.position} entry={entry} />
              ))}
              {myOutsideTop && <RankingRow entry={myOutsideTop} />}
            </ul>
          )}
        </>
      )}

      {!loading && !fetchError && !myEntry && isCurrentMonth && (
        <p className="mt-3 text-center text-xs text-slate-500">
          Todavía no tenés ventas nuevas este mes. Con {nextFloor} ya podés pelear el 3er puesto.
        </p>
      )}
    </section>
  );
}

function PodiumCard({ entry, isCurrentMonth }: { entry: ResellerRankingEntry; isCurrentMonth: boolean }) {
  const won = entry.rewardUsdt > 0;
  const minForPosition = POSITION_MIN_SALES[entry.position - 1];
  return (
    <div
      className={`flex min-w-0 flex-col items-center gap-0.5 rounded-2xl border p-3 text-center ${
        entry.isMe ? 'border-[#60A5FA] bg-[#60A5FA]/10' : 'border-white/[0.07] bg-white/[0.02]'
      }`}
    >
      <span className={`text-2xl ${won ? '' : 'opacity-40 grayscale'}`}>{MEDALS[entry.position - 1]}</span>
      <p className="max-w-full truncate font-display text-base font-bold text-white">
        {entry.displayName}{entry.isMe ? ' (vos)' : ''}
      </p>
      <p className="text-xs text-slate-400">{entry.salesCount} {entry.salesCount === 1 ? 'venta' : 'ventas'}</p>
      {won ? (
        <p className="mt-1 text-sm font-bold text-[#4ADE80]">{entry.rewardUsdt} USDT</p>
      ) : (
        <p className="mt-1 text-[11px] text-slate-500">
          {isCurrentMonth
            ? `Faltan ${Math.max(minForPosition - entry.salesCount, 0)} para el premio`
            : `No llegó a ${minForPosition} ventas`}
        </p>
      )}
    </div>
  );
}

function RankingRow({ entry }: { entry: ResellerRankingEntry }) {
  return (
    <li className={`flex items-center gap-3 px-4 py-2 text-sm ${entry.isMe ? 'bg-[#60A5FA]/10' : ''}`}>
      <span className="w-8 flex-shrink-0 text-slate-500">#{entry.position}</span>
      <span className="min-w-0 flex-1 truncate text-white">
        {entry.displayName}{entry.isMe ? ' (vos)' : ''}
      </span>
      <span className="flex-shrink-0 text-slate-400">{entry.salesCount} {entry.salesCount === 1 ? 'venta' : 'ventas'}</span>
    </li>
  );
}
