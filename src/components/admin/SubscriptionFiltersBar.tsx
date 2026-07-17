import { Search } from 'lucide-react';

type FilterValue = 'all' | 'pending' | 'dueSoon' | 'expired' | 'cancelled' | 'waitingReplacement';

interface SubscriptionFiltersBarProps {
  search: string;
  onSearchChange: (value: string) => void;
  filter: FilterValue;
  onFilterChange: (value: FilterValue) => void;
  pendingRenewalScope: 'all' | 'renewals';
  onPendingRenewalScopeChange: (value: 'all' | 'renewals') => void;
  totalCount: number;
  dueSoonCount: number;
  pendingCount: number;
  expiredCount: number;
  cancelledCount: number;
  waitingReplacementCount: number;
  onExpandAll: () => void;
  onCollapseAll: () => void;
}

export function SubscriptionFiltersBar({
  search,
  onSearchChange,
  filter,
  onFilterChange,
  pendingRenewalScope,
  onPendingRenewalScopeChange,
  totalCount,
  dueSoonCount,
  pendingCount,
  expiredCount,
  cancelledCount,
  waitingReplacementCount,
  onExpandAll,
  onCollapseAll,
}: SubscriptionFiltersBarProps) {
  return (
    <>
      <div className="relative w-full md:max-w-md">
        <Search className="absolute left-3 sm:left-4 top-1/2 h-3.5 sm:h-4 w-3.5 sm:w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Buscar por cliente o servicio..."
          className="w-full rounded-3xl border border-border bg-secondary/70 py-2 sm:py-3 pl-10 sm:pl-12 pr-3 sm:pr-4 text-xs sm:text-sm text-white outline-none focus:border-primary transition"
        />
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2 overflow-x-auto pb-2 md:pb-0">
          <button
            type="button"
            onClick={onExpandAll}
            className="rounded-2xl bg-white/5 px-3 sm:px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10 whitespace-nowrap flex-shrink-0"
          >
            Expandir todo
          </button>
          <button
            type="button"
            onClick={onCollapseAll}
            className="rounded-2xl bg-white/5 px-3 sm:px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/10 whitespace-nowrap flex-shrink-0"
          >
            Contraer todo
          </button>
        </div>
        <div className="flex flex-col gap-3 sm:gap-2 sm:flex-row sm:items-center">
          {filter === 'pending' && (
            <div className="inline-flex rounded-3xl border border-white/10 bg-white/5 p-1">
              <button
                type="button"
                onClick={() => onPendingRenewalScopeChange('all')}
                className={`px-3 py-2 rounded-2xl text-xs font-semibold transition ${pendingRenewalScope === 'all'
                  ? 'bg-[#1a6fff] text-white shadow-[0_0_20px_rgba(26,111,255,0.35)]'
                  : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                Todos los pendientes
              </button>
              <button
                type="button"
                onClick={() => onPendingRenewalScopeChange('renewals')}
                className={`px-3 py-2 rounded-2xl text-xs font-semibold transition ${pendingRenewalScope === 'renewals'
                  ? 'bg-[#1a6fff] text-white shadow-[0_0_20px_rgba(26,111,255,0.35)]'
                  : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                Solo renovaciones
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 sm:gap-2 overflow-x-auto pb-2 md:pb-0">
            <button
              type="button"
              onClick={() => onFilterChange('all')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-primary text-primary-foreground shadow-[0_0_20px_hsl(var(--primary)/0.3)]'
                  : 'bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              Todas ({totalCount})
            </button>
            <button
              type="button"
              onClick={() => onFilterChange('dueSoon')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'dueSoon'
                  ? 'bg-amber-500 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.35)]'
                  : 'bg-amber-500/10 border border-amber-500/30 text-amber-200 hover:bg-amber-500/20'
              }`}
            >
              Vence pronto ({dueSoonCount})
            </button>
            <button
              type="button"
              onClick={() => onFilterChange('pending')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex items-center gap-1.5 sm:gap-2 flex-shrink-0 whitespace-nowrap ${
                filter === 'pending'
                  ? 'bg-emerald-600 text-white shadow-[0_0_20px_rgba(16,185,129,0.35)]'
                  : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
              }`}
            >
              Confirmaciones Pendientes ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => onFilterChange('expired')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'expired'
                  ? 'bg-gray-600 text-white shadow-[0_0_20px_rgba(75,85,99,0.35)]'
                  : 'bg-gray-500/10 border border-gray-500/30 text-gray-300 hover:bg-gray-500/20'
              }`}
            >
              Expirados ({expiredCount})
            </button>
            <button
              type="button"
              onClick={() => onFilterChange('cancelled')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'cancelled'
                  ? 'bg-red-600 text-white shadow-[0_0_20px_rgba(220,38,38,0.35)]'
                  : 'bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20'
              }`}
            >
              Cancelados ({cancelledCount})
            </button>
            <button
              type="button"
              onClick={() => onFilterChange('waitingReplacement')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex-shrink-0 whitespace-nowrap ${
                filter === 'waitingReplacement'
                  ? 'bg-amber-600 text-white shadow-[0_0_20px_rgba(217,119,6,0.35)]'
                  : 'bg-amber-600/10 border border-amber-600/30 text-amber-300 hover:bg-amber-600/20'
              }`}
            >
              Esperando Reposición ({waitingReplacementCount})
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
