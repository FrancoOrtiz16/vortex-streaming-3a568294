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
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => onFilterChange('all')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all w-full text-center border ${
                filter === 'all'
                  ? 'bg-[linear-gradient(135deg,#3B82F6,#1a5fd6)] text-white shadow-[0_0_20px_rgba(59,130,246,0.35)] border-transparent'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              Todas ({totalCount})
            </button>
            <button
              type="button"
              onClick={() => onFilterChange('dueSoon')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all w-full text-center border ${
                filter === 'dueSoon'
                  ? 'bg-[#332411] border-[#F59E0B] text-[#FBBF24] shadow-[0_0_20px_rgba(245,158,11,0.18)]'
                  : 'bg-[#332411] border-[#F59E0B] text-[#FBBF24] hover:bg-[#3b2914]'
              }`}
            >
              Vence pronto ({dueSoonCount})
            </button>
            <button
              type="button"
              onClick={() => onFilterChange('pending')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 sm:gap-2 w-full text-center border ${
                filter === 'pending'
                  ? 'bg-[#0f2a1a] border-[#22C55E] text-[#4ADE80] shadow-[0_0_20px_rgba(34,197,94,0.18)]'
                  : 'bg-[#0f2a1a] border-[#22C55E] text-[#4ADE80] hover:bg-[#12331d]'
              }`}
            >
              Confirmaciones Pendientes ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => onFilterChange('expired')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all w-full text-center border ${
                filter === 'expired'
                  ? 'bg-[#331013] border-[#EF4444] text-[#F87171] shadow-[0_0_20px_rgba(239,68,68,0.18)]'
                  : 'bg-[#331013] border-[#EF4444] text-[#F87171] hover:bg-[#43151c]'
              }`}
            >
              Expirados ({expiredCount})
            </button>
            <button
              type="button"
              onClick={() => onFilterChange('cancelled')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all w-full text-center border ${
                filter === 'cancelled'
                  ? 'bg-[#2a0d10] border-[#b91c1c] text-[#e59090] shadow-[0_0_20px_rgba(185,28,28,0.18)]'
                  : 'bg-[#2a0d10] border-[#b91c1c] text-[#e59090] hover:bg-[#371116]'
              }`}
            >
              Cancelados ({cancelledCount})
            </button>
            <button
              type="button"
              onClick={() => onFilterChange('waitingReplacement')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all w-full text-center border ${
                filter === 'waitingReplacement'
                  ? 'bg-[#332411] border-[#F59E0B] text-[#FBBF24] shadow-[0_0_20px_rgba(245,158,11,0.18)]'
                  : 'bg-[#332411] border-[#F59E0B] text-[#FBBF24] hover:bg-[#3b2914]'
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
