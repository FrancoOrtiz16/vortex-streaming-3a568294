type FilterValue = 'all' | 'pending' | 'dueSoon' | 'expired' | 'cancelled' | 'waitingReplacement';

interface SubscriptionKpiCardsProps {
  activeSubscriptionsCount: number;
  pendingCount: number;
  dueSoonCount: number;
  uniqueServicesCount: number;
  filter: FilterValue;
  onFilterChange: (value: FilterValue) => void;
}

/** Cifras de la sección. Tocar una aplica su filtro a la lista. */
export function SubscriptionKpiCards({
  activeSubscriptionsCount,
  pendingCount,
  dueSoonCount,
  uniqueServicesCount,
  filter,
  onFilterChange,
}: SubscriptionKpiCardsProps) {
  const tiles: Array<{ label: string; value: number; target: FilterValue; tone?: 'warn' | 'ok' }> = [
    { label: 'Activas', value: activeSubscriptionsCount, target: 'all' },
    { label: 'Pagos por aprobar', value: pendingCount, target: 'pending', tone: pendingCount > 0 ? 'warn' : undefined },
    { label: 'Vencen en 7 días', value: dueSoonCount, target: 'dueSoon', tone: dueSoonCount > 0 ? 'warn' : undefined },
    { label: 'Servicios distintos', value: uniqueServicesCount, target: 'all' },
  ];
  return (
    <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 lg:grid-cols-4">
      {tiles.map((t, i) => {
        const active = filter === t.target && (t.target !== 'all' || i === 0);
        return (
          <button
            key={t.label}
            type="button"
            onClick={() => onFilterChange(t.target)}
            className={`rounded-2xl border bg-gradient-to-b from-[#0f131b] to-[#080b12] px-4 py-3 text-left transition hover:border-[#1a8cff]/50 ${
              t.tone === 'warn' ? 'border-amber-400/35' : 'border-[#283042]'
            } ${active ? 'ring-1 ring-inset ring-[#1a8cff]' : ''}`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">{t.label}</p>
            <p className={`mt-0.5 font-display text-[22px] font-bold leading-tight ${t.tone === 'warn' ? 'text-amber-400' : 'text-white'}`}>{t.value}</p>
          </button>
        );
      })}
    </div>
  );
}
