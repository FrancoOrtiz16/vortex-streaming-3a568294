import { Search } from 'lucide-react';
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
}

const TAB_BASE =
  'rounded-2xl border px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider transition-all whitespace-nowrap sm:px-3 sm:py-2 sm:text-[11px]';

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
}: ResellerFiltersBarProps) {
  const tabs: Array<{ value: ResellerFilter; label: string; count: number; idle: string; active: string }> = [
    {
      value: 'all',
      label: 'Todas',
      count: totalCount,
      idle: 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10',
      active: 'bg-[linear-gradient(135deg,#3B82F6,#1a5fd6)] border-transparent text-white shadow-[0_0_20px_rgba(59,130,246,0.35)]',
    },
    {
      value: 'dueSoon',
      label: 'Vence pronto',
      count: dueSoonCount,
      idle: 'bg-[#332411] border-[#F59E0B] text-[#FBBF24] hover:bg-[#3b2914]',
      active: 'bg-[#332411] border-[#F59E0B] text-[#FBBF24] shadow-[0_0_20px_rgba(245,158,11,0.18)]',
    },
    {
      value: 'pending',
      label: 'Confirmaciones pendientes',
      count: pendingCount,
      idle: 'bg-[#0f2a1a] border-[#22C55E] text-[#4ADE80] hover:bg-[#12331d]',
      active: 'bg-[#0f2a1a] border-[#22C55E] text-[#4ADE80] shadow-[0_0_20px_rgba(34,197,94,0.18)]',
    },
    {
      value: 'expired',
      label: 'Expirados',
      count: expiredCount,
      idle: 'bg-[#331013] border-[#EF4444] text-[#F87171] hover:bg-[#43151c]',
      active: 'bg-[#331013] border-[#EF4444] text-[#F87171] shadow-[0_0_20px_rgba(239,68,68,0.18)]',
    },
    {
      value: 'cancelled',
      label: 'Cancelados',
      count: cancelledCount,
      idle: 'bg-[#2a0d10] border-[#b91c1c] text-[#e59090] hover:bg-[#371116]',
      active: 'bg-[#2a0d10] border-[#b91c1c] text-[#e59090] shadow-[0_0_20px_rgba(185,28,28,0.18)]',
    },
  ];

  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => onFilterChange(tab.value)}
            aria-pressed={filter === tab.value}
            className={`${TAB_BASE} ${filter === tab.value ? tab.active : tab.idle}`}
          >
            {tab.label} ({tab.count})
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative w-full sm:w-52">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Buscar cliente o servicio..."
            aria-label="Buscar cliente o servicio"
            className="w-full rounded-2xl border border-white/10 bg-white/[0.04] py-2 pl-10 pr-3 text-xs text-white outline-none transition placeholder:text-slate-500 focus:border-[#3B82F6]"
          />
        </div>
        <select
          value={sort}
          onChange={(event) => onSortChange(event.target.value as ResellerSort)}
          aria-label="Ordenar clientes"
          className="w-full rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-slate-300 outline-none transition focus:border-[#3B82F6] sm:w-auto"
        >
          <option value="expiry">Vence primero</option>
          <option value="recent">Más recientes</option>
          <option value="client">Cliente (A-Z)</option>
          <option value="profit">Mayor ganancia</option>
        </select>
      </div>
    </div>
  );
}
