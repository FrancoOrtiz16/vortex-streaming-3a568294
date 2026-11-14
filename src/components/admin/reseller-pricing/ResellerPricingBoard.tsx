import type { ReactNode } from 'react';
import { Loader2, Search, Undo2 } from 'lucide-react';
import { formatCurrency } from '@/lib/priceFormat';

/**
 * Vista compartida de los precios para resellers (streaming y gaming). Las
 * dos secciones calculan sus datos y guardan igual que antes; aquí solo vive
 * cómo se ven: cifras, buscador y filtros, grupos en tarjetas y la barra de
 * cambios sin aplicar.
 */

export type PricingFilter = 'all' | 'unset' | 'set' | 'hidden';

export interface PricingRowValue {
  custom_price: string;
  discount_percent: string;
}

export interface PricingBoardItem {
  id: string;
  title: string;
  subtitle?: string | null;
  regularPrice: number;
  /** Precio de promoción vigente en la tienda (solo informativo). */
  promoPrice?: number | null;
  hidden: boolean;
  upcoming?: boolean;
  row: PricingRowValue;
  effectivePrice: number;
}

export interface PricingBoardGroup {
  label: string;
  items: PricingBoardItem[];
}

interface ResellerPricingBoardProps {
  title: string;
  resellerCount: number | null;
  itemNoun: { one: string; many: string };
  loading: boolean;
  groups: PricingBoardGroup[];
  totalItems: number;
  counts: Record<PricingFilter, number>;
  filter: PricingFilter;
  onFilterChange: (value: PricingFilter) => void;
  filterLabels: Record<PricingFilter, string>;
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  averageDiscount: number | null;
  dirtyIds: Set<string>;
  onFieldChange: (id: string, field: keyof PricingRowValue, value: string) => void;
  onDiscard: () => void;
  onSave: () => void;
  saving: boolean;
  /** Acciones secundarias (copiar mensajes). */
  extraActions?: ReactNode;
}

const FILTER_ORDER: PricingFilter[] = ['all', 'unset', 'set', 'hidden'];
const CARD = 'rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12]';
const ROW_COLS = 'lg:grid lg:grid-cols-[minmax(0,1.6fr)_110px_150px_120px_130px] lg:items-center lg:gap-3';
const INPUT =
  'h-10 w-full min-w-0 rounded-[10px] border border-[#283042] bg-white/[0.03] px-3 text-[13.5px] text-white tabular-nums outline-none transition placeholder:text-[#647086] focus:border-[#1a8cff] focus:bg-[#1a8cff]/[0.05]';

export function ResellerPricingBoard({
  title,
  resellerCount,
  itemNoun,
  loading,
  groups,
  totalItems,
  counts,
  filter,
  onFilterChange,
  filterLabels,
  search,
  onSearchChange,
  searchPlaceholder,
  averageDiscount,
  dirtyIds,
  onFieldChange,
  onDiscard,
  onSave,
  saving,
  extraActions,
}: ResellerPricingBoardProps) {
  const dirty = dirtyIds.size;
  const kpis = [
    { label: itemNoun.many.charAt(0).toUpperCase() + itemNoun.many.slice(1), value: String(counts.all), hint: `${counts.hidden} ocultos en tienda`, tone: 'text-white' },
    { label: 'Con precio reseller', value: String(counts.set), hint: 'Precio fijo o descuento', tone: 'text-emerald-400' },
    { label: 'Sin configurar', value: String(counts.unset), hint: 'Pagan el precio regular', tone: counts.unset > 0 ? 'text-amber-300' : 'text-white', filter: 'unset' as PricingFilter },
    { label: 'Descuento promedio', value: averageDiscount === null ? '—' : `${averageDiscount.toFixed(0)}%`, hint: 'Sobre el precio regular', tone: 'text-[#5aaeff]' },
  ];

  return (
    <div className="space-y-3.5 pb-24 text-white">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-bold">{title}</h2>
          <p className="mt-0.5 text-[13px] text-[#98a1b3]">
            Se aplican a {resellerCount === null ? 'todos los resellers' : `los ${resellerCount} reseller${resellerCount === 1 ? '' : 's'} activos`}. Precio fijo o descuento sobre el precio regular.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {extraActions}
          <button
            type="button"
            onClick={onSave}
            disabled={saving || loading || totalItems === 0}
            title="Aplica los precios guardados a todos los resellers"
            className="inline-flex h-[38px] items-center gap-1.5 rounded-[11px] bg-[#2563eb] px-3.5 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {saving ? 'Aplicando…' : 'Aplicar a todos los resellers'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 lg:grid-cols-4">
        {kpis.map((k) => {
          const content = (
            <>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">{k.label}</p>
              <p className={`mt-1 font-display text-[22px] font-bold leading-tight tabular-nums sm:text-[26px] ${k.tone}`}>{loading ? '…' : k.value}</p>
              <p className="truncate text-xs text-[#98a1b3]">{k.hint}</p>
            </>
          );
          return k.filter ? (
            <button key={k.label} type="button" onClick={() => onFilterChange(k.filter!)} className={`${CARD} px-4 py-3.5 text-left transition hover:border-amber-400/40`}>
              {content}
            </button>
          ) : (
            <div key={k.label} className={`${CARD} px-4 py-3.5`}>{content}</div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-full sm:basis-auto sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647086]" aria-hidden="true" />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label="Buscar"
            className="h-[38px] w-full rounded-[11px] border border-[#283042] bg-white/[0.03] pl-9 pr-3 text-[13px] text-white outline-none placeholder:text-[#647086] focus:border-[#1a8cff]"
          />
        </div>
        <div className="flex w-full gap-1.5 overflow-x-auto [scrollbar-width:none] sm:w-auto [&::-webkit-scrollbar]:hidden">
          {FILTER_ORDER.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => onFilterChange(value)}
              aria-pressed={filter === value}
              className={`inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-semibold transition ${
                filter === value ? 'border-[#2563eb] bg-[#2563eb] text-white' : 'border-[#283042] bg-white/[0.03] text-[#cbd5e1] hover:bg-white/[0.07]'
              }`}
            >
              {filterLabels[value]}
              <small className={filter === value ? 'text-white/80' : value === 'unset' && counts.unset > 0 ? 'text-amber-300' : 'text-[#647086]'}>{counts[value]}</small>
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className={`${CARD} flex items-center justify-center gap-2 px-4 py-10 text-sm text-[#98a1b3]`}>
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando precios…
        </div>
      ) : totalItems === 0 ? (
        <div className={`${CARD} px-4 py-10 text-center text-sm text-[#98a1b3]`}>No hay {itemNoun.many} cargados.</div>
      ) : groups.length === 0 ? (
        <div className={`${CARD} px-4 py-10 text-center text-sm text-[#98a1b3]`}>Ningún {itemNoun.one} coincide con la búsqueda o el filtro.</div>
      ) : (
        groups.map((group) => (
          <section key={group.label} className={`${CARD} overflow-hidden`}>
            <div className="flex items-center gap-2 border-b border-[#1c2230] px-4 py-2.5">
              <h3 className="font-display text-[15px] font-semibold">{group.label}</h3>
              <span className="text-xs text-[#647086]">{group.items.length}</span>
            </div>
            <div className={`hidden border-b border-[#1c2230] px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#647086] ${ROW_COLS}`}>
              <span>{itemNoun.one.charAt(0).toUpperCase() + itemNoun.one.slice(1)}</span>
              <span className="text-right">Regular</span>
              <span>Precio reseller</span>
              <span>Descuento</span>
              <span className="text-right">Paga el reseller</span>
            </div>
            {group.items.map((item, idx) => {
              const isDirty = dirtyIds.has(item.id);
              const saving_ = item.regularPrice > 0 ? Math.max(0, 1 - item.effectivePrice / item.regularPrice) * 100 : 0;
              const configured = item.row.custom_price.trim() !== '' || item.row.discount_percent.trim() !== '';
              return (
                <div
                  key={item.id}
                  className={`relative px-4 py-3 ${idx > 0 ? 'border-t border-[#1c2230]' : ''} ${ROW_COLS} ${item.hidden ? 'opacity-70' : ''}`}
                >
                  {isDirty && <span className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-[#1a8cff]" aria-hidden="true" />}
                  <div className="flex min-w-0 items-start justify-between gap-3 lg:block">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold leading-snug">
                        {item.title}
                        {isDirty && <span className="ml-1.5 align-middle text-[10.5px] font-semibold text-[#5aaeff]">· sin aplicar</span>}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#647086]">
                        {item.subtitle && <span>{item.subtitle}</span>}
                        {item.hidden && <span className="rounded-full border border-[#283042] px-1.5 py-px text-[10.5px] font-semibold text-[#98a1b3]">Oculto en tienda</span>}
                        {item.upcoming && <span className="rounded-full border border-amber-400/30 px-1.5 py-px text-[10.5px] font-semibold text-amber-300">Próximamente</span>}
                        {!configured && <span className="rounded-full border border-dashed border-amber-400/40 px-1.5 py-px text-[10.5px] font-semibold text-amber-300">Sin configurar</span>}
                      </div>
                    </div>
                    <div className="shrink-0 text-right lg:hidden">
                      <p className="text-[11px] text-[#647086]">Regular</p>
                      <p className="text-[13px] font-semibold tabular-nums">{formatCurrency(item.regularPrice)}</p>
                    </div>
                  </div>

                  <p className="hidden text-right text-[13px] tabular-nums lg:block">
                    {formatCurrency(item.regularPrice)}
                    {item.promoPrice != null && <span className="block text-[11px] text-amber-300">Promo {formatCurrency(item.promoPrice)}</span>}
                  </p>

                  <div className="mt-2.5 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 lg:contents">
                    <label className="block min-w-0">
                      <span className="mb-1 block text-[11px] text-[#647086] lg:hidden">Precio reseller</span>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-[#647086]">$</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          value={item.row.custom_price}
                          onChange={(e) => onFieldChange(item.id, 'custom_price', e.target.value)}
                          placeholder="Fijo"
                          aria-label={`Precio reseller de ${item.title}`}
                          className={`${INPUT} pl-6`}
                        />
                      </div>
                    </label>
                    <label className="block min-w-0">
                      <span className="mb-1 block text-[11px] text-[#647086] lg:hidden">Descuento</span>
                      <div className="relative">
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.1"
                          min="0"
                          max="100"
                          value={item.row.discount_percent}
                          onChange={(e) => onFieldChange(item.id, 'discount_percent', e.target.value)}
                          placeholder="0"
                          aria-label={`Descuento de ${item.title}`}
                          className={`${INPUT} pr-7`}
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#647086]">%</span>
                      </div>
                    </label>
                  </div>

                  <div className="mt-2 flex items-baseline justify-between gap-2 lg:mt-0 lg:block lg:text-right">
                    <span className="text-[11px] text-[#647086] lg:hidden">Paga el reseller</span>
                    <span>
                      <span className="font-display text-[15px] font-bold tabular-nums">{formatCurrency(item.effectivePrice)}</span>
                      {saving_ > 0.05 && <span className="ml-1.5 text-[11.5px] font-semibold text-emerald-400 lg:ml-0 lg:block">−{saving_.toFixed(0)}%</span>}
                    </span>
                  </div>
                </div>
              );
            })}
          </section>
        ))
      )}

      {dirty > 0 && (
        <div className="fixed inset-x-3 bottom-[calc(80px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-[520px] lg:bottom-5 lg:left-auto lg:right-6 lg:mx-0 lg:w-[440px]">
          <div className="flex items-center gap-2.5 rounded-[16px] border border-[#1a8cff]/45 bg-[#0b1220]/95 px-3.5 py-2.5 shadow-[0_18px_40px_rgba(0,0,0,0.55)] backdrop-blur-md">
            <p className="min-w-0 flex-1 truncate text-[13px] text-[#98a1b3]">
              <b className="text-white">{dirty}</b> cambio{dirty === 1 ? '' : 's'} sin aplicar
            </p>
            <button type="button" onClick={onDiscard} disabled={saving} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border border-[#283042] px-3 text-[12.5px] font-semibold text-[#cbd5e1] hover:bg-white/[0.06] disabled:opacity-50">
              <Undo2 className="h-3.5 w-3.5" /> Descartar
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={saving || loading || totalItems === 0}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] bg-[#2563eb] px-3.5 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saving ? 'Aplicando…' : 'Aplicar'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
