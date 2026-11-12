import { ChevronDown, Search } from 'lucide-react';
import type { ResellerFilter } from './resellerUtils';

export type ResellerSort = 'expiry' | 'recent' | 'client' | 'profit';

interface ResellerFiltersBarProps {
  filter: ResellerFilter;
  onFilterChange: (value: ResellerFilter) => void;
  search: string;
  onSearchChange: (value: string) => void;
  sort: ResellerSort;
  onSortChange: (value: ResellerSort) => void;
  totalCount: number;
  dueSoonCount: number;
  pendingCount: number;
  expiredCount: number;
  cancelledCount: number;
  unpricedCount: number;
}

/**
 * Título "Mis clientes" con orden y búsqueda, y debajo los filtros como
 * pastillas en una sola fila que se desliza en celular.
 */
export function ResellerFiltersBar({
  filter,
  onFilterChange,
  search,
  onSearchChange,
  sort,
  onSortChange,
  totalCount,
  dueSoonCount,
  pendingCount,
  expiredCount,
  cancelledCount,
  unpricedCount,
}: ResellerFiltersBarProps) {
  const tabs: Array<{ value: ResellerFilter; label: string; count: number; warn?: boolean }> = [
    { value: 'all', label: 'Todas', count: totalCount },
    { value: 'dueSoon', label: 'Vence pronto', count: dueSoonCount, warn: true },
    { value: 'unpriced', label: 'Sin precio', count: unpricedCount, warn: true },
    { value: 'pending', label: 'Por confirmar', count: pendingCount },
    { value: 'expired', label: 'Expiradas', count: expiredCount },
    { value: 'cancelled', label: 'Canceladas', count: cancelledCount },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <h2 className="mr-auto font-display text-[17px] font-semibold text-white">Mis clientes</h2>
      <div className="relative order-2 basis-full sm:order-none sm:basis-auto">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-[15px] w-[15px] -translate-y-1/2 text-[#647086]"
          aria-hidden="true"
        />
        <input
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Buscar cliente o servicio"
          aria-label="Buscar cliente o servicio"
          className="h-[38px] w-full rounded-[11px] border border-[#283042] bg-white/[0.03] pl-9 pr-3 text-[13px] text-white outline-none transition placeholder:text-[#647086] focus:border-[#1a8cff] sm:w-64"
        />
      </div>
      <div className="relative">
        <select
          value={sort}
          onChange={(event) => onSortChange(event.target.value as ResellerSort)}
          aria-label="Ordenar clientes"
          className="h-[38px] appearance-none rounded-[11px] border border-[#283042] bg-[#0f131b] pl-3 pr-8 text-[13px] font-semibold text-white outline-none transition focus:border-[#1a8cff]"
        >
          <option value="expiry">Vence primero</option>
          <option value="recent">Más recientes</option>
          <option value="client">Cliente (A-Z)</option>
          <option value="profit">Mayor ganancia</option>
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#647086]" aria-hidden="true" />
      </div>
      <div className="order-3 flex w-full gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((tab) => {
          const active = filter === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => onFilterChange(tab.value)}
              aria-pressed={active}
              className={`inline-flex h-[34px] flex-shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition ${
                active
                  ? 'border-[#2563eb] bg-[#2563eb] text-white'
                  : 'border-[#283042] bg-white/[0.03] text-[#cbd5e1] hover:bg-white/[0.07]'
              }`}
            >
              {tab.label}
              <small
                className={`text-[11px] ${
                  active ? 'text-white/80' : tab.warn && tab.count > 0 ? 'text-[#f5b041]' : 'text-[#647086]'
                }`}
              >
                {tab.count}
              </small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
