import { ChevronsDownUp, ChevronsUpDown, Search } from 'lucide-react';

type FilterValue = 'all' | 'pending' | 'dueSoon' | 'expired' | 'cancelled' | 'waitingReplacement';
type SortValue = 'soon' | 'name' | 'count';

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
  sortBy: SortValue;
  onSortChange: (value: SortValue) => void;
}

/**
 * Barra fija arriba de la lista: buscador, orden, abrir/cerrar todo y los
 * filtros en una fila que se desliza (antes, en celular, eran 6 botones a
 * todo el ancho uno debajo del otro).
 */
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
  sortBy,
  onSortChange,
}: SubscriptionFiltersBarProps) {
  const chips: Array<{ value: FilterValue; label: string; count: number }> = [
    { value: 'all', label: 'Todas', count: totalCount },
    { value: 'dueSoon', label: 'Vencen pronto', count: dueSoonCount },
    { value: 'pending', label: 'Pagos por aprobar', count: pendingCount },
    { value: 'expired', label: 'Expiradas', count: expiredCount },
    { value: 'cancelled', label: 'Canceladas', count: cancelledCount },
    { value: 'waitingReplacement', label: 'Esperando reposición', count: waitingReplacementCount },
  ];
  const iconBtn = 'grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-[#283042] bg-white/[0.04] text-slate-300 transition hover:bg-white/[0.08] hover:text-white';

  return (
    <div className="sticky top-0 z-20 -mx-[13px] space-y-2.5 border-b border-[#1c2230] bg-[rgba(4,6,11,0.92)] px-[13px] py-3 backdrop-blur-md md:-mx-5 md:px-5">
      <div className="flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Buscar</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647086]" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar cliente, correo, servicio o ID…"
            className="h-[38px] w-full rounded-full border border-[#283042] bg-white/[0.04] pl-10 pr-4 text-[13px] text-white outline-none transition placeholder:text-[#647086] focus:border-[#1a8cff]"
          />
        </label>
        <select
          value={sortBy}
          onChange={(e) => onSortChange(e.target.value as SortValue)}
          aria-label="Ordenar clientes"
          className="hidden h-[38px] rounded-full border border-[#283042] bg-white/[0.04] px-3.5 text-[13px] font-semibold text-white outline-none sm:block"
        >
          <option value="soon">Vence primero</option>
          <option value="name">Nombre A–Z</option>
          <option value="count">Más servicios</option>
        </select>
        <button type="button" onClick={onExpandAll} className={iconBtn} title="Abrir todos" aria-label="Abrir todos">
          <ChevronsUpDown className="h-4 w-4" />
        </button>
        <button type="button" onClick={onCollapseAll} className={iconBtn} title="Cerrar todos" aria-label="Cerrar todos">
          <ChevronsDownUp className="h-4 w-4" />
        </button>
      </div>

      <div className="-mx-[13px] flex gap-1.5 overflow-x-auto px-[13px] [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
        {chips.map((chip) => {
          const active = filter === chip.value;
          return (
            <button
              key={chip.value}
              type="button"
              onClick={() => onFilterChange(chip.value)}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold transition ${
                active
                  ? 'border-[#2563eb] bg-[#2563eb] text-white'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {chip.label}
              <span className={`text-[11px] ${active ? 'text-white/80' : 'text-[#647086]'}`}>{chip.count}</span>
            </button>
          );
        })}
      </div>

      {filter === 'pending' && (
        <div className="inline-flex rounded-full border border-white/10 bg-white/5 p-1">
          <button
            type="button"
            onClick={() => onPendingRenewalScopeChange('all')}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${pendingRenewalScope === 'all' ? 'bg-[#1a8cff] text-white' : 'text-slate-300 hover:bg-white/10'}`}
          >
            Todos los pendientes
          </button>
          <button
            type="button"
            onClick={() => onPendingRenewalScopeChange('renewals')}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${pendingRenewalScope === 'renewals' ? 'bg-[#1a8cff] text-white' : 'text-slate-300 hover:bg-white/10'}`}
          >
            Solo renovaciones
          </button>
        </div>
      )}
    </div>
  );
}
