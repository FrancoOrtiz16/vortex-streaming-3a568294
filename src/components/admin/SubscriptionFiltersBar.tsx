import { Search } from 'lucide-react';
import { FilterChip } from './FilterChip';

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
          placeholder="Buscar por cliente, correo de suscripción o servicio..."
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
            <FilterChip active={filter === 'all'} onClick={() => onFilterChange('all')}>
              Todas ({totalCount})
            </FilterChip>
            <FilterChip active={filter === 'dueSoon'} onClick={() => onFilterChange('dueSoon')}>
              Vence pronto ({dueSoonCount})
            </FilterChip>
            <FilterChip active={filter === 'pending'} onClick={() => onFilterChange('pending')}>
              Confirmaciones pendientes ({pendingCount})
            </FilterChip>
            <FilterChip active={filter === 'expired'} onClick={() => onFilterChange('expired')}>
              Expirados ({expiredCount})
            </FilterChip>
            <FilterChip active={filter === 'cancelled'} onClick={() => onFilterChange('cancelled')}>
              Cancelados ({cancelledCount})
            </FilterChip>
            <FilterChip active={filter === 'waitingReplacement'} onClick={() => onFilterChange('waitingReplacement')}>
              Esperando reposición ({waitingReplacementCount})
            </FilterChip>
          </div>
        </div>
      </div>
    </>
  );
}
