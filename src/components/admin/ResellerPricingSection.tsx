import { useEffect, useMemo, useState } from 'react';
import { Copy, Search } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useServices } from '@/hooks/useServices';
import { useCurrency } from '@/context/CurrencyContext';
import { toast } from 'sonner';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { buildDefaultPriceCatalogMessage, computeEffectivePrice } from '@/lib/resellerDefaultPriceCatalog';
import { formatCurrency } from '@/lib/priceFormat';
import { computeResellerPriceChanges, sendResellerPriceChangePush, type ResellerPriceChange } from '@/lib/resellerPriceChangeNotice';

interface DefaultRow {
  id: string | null;
  custom_price: string;
  discount_percent: string;
}

const EMPTY_ROW: DefaultRow = {
  id: null,
  custom_price: '',
  discount_percent: '',
};

type PricingFilter = 'all' | 'unset' | 'set' | 'hidden';
const FILTERS: Array<{ value: PricingFilter; label: string }> = [
  { value: 'all', label: 'Todos' },
  { value: 'unset', label: 'Sin precio reseller' },
  { value: 'set', label: 'Con precio reseller' },
  { value: 'hidden', label: 'Ocultos en tienda' },
];

const parseNumber = (value: string) => {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

export function ResellerPricingSection() {
  // Todos los servicios, también los ocultos en la tienda: el precio de
  // reseller se configura aunque el producto todavía no esté a la venta.
  const { services, loading: servicesLoading } = useServices({ includeUnavailable: true });
  // Los mensajes de catálogo que se copian para enviar solo llevan lo que se
  // puede comprar hoy.
  const visibleServices = useMemo(
    () => services.filter((service) => service.is_available && !service.is_upcoming),
    [services],
  );
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<PricingFilter>('all');
  const [categoryNames, setCategoryNames] = useState<Record<string, string>>({});
  const { rate } = useCurrency();
  const [rows, setRows] = useState<Record<string, DefaultRow>>({});
  const [loadingDefaults, setLoadingDefaults] = useState(true);
  const [resellerCount, setResellerCount] = useState<number | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [categorySort, setCategorySort] = useState<Record<string, number>>({});
  const [copying, setCopying] = useState(false);
  const [copyingRegular, setCopyingRegular] = useState(false);

  const [reloadKey, setReloadKey] = useState(0);

  useRealtimeRefresh('admin-reseller-pricing', ['reseller_price_defaults', 'services', 'categories', 'user_roles'], () => setReloadKey((k) => k + 1));

  useEffect(() => {
    let isMounted = true;

    const load = async () => {
      setLoadingDefaults(true);

      const [defaultsRes, resellersRes, categoriesRes] = await Promise.all([
        supabase.from('reseller_price_defaults').select('id,service_id,custom_price,discount_percent'),
        supabase.from('user_roles').select('user_id').eq('role', 'reseller' as any),
        supabase.from('categories').select('id, name, sort_order'),
      ]);

      if (!isMounted) return;

      if (defaultsRes.error) {
        toast.error('Error cargando precios de revendedores');
      } else {
        const nextRows: Record<string, DefaultRow> = {};
        (defaultsRes.data ?? []).forEach((row: any) => {
          nextRows[row.service_id] = {
            id: row.id,
            custom_price: row.custom_price !== null ? String(row.custom_price) : '',
            discount_percent: row.discount_percent !== null ? String(row.discount_percent) : '',
          };
        });
        setRows(nextRows);
      }

      if (!categoriesRes.error) {
        const nextSort: Record<string, number> = {};
        const nextNames: Record<string, string> = {};
        ((categoriesRes.data ?? []) as Array<{ id: string; name: string; sort_order: number | null }>).forEach((category) => {
          nextSort[category.name] = category.sort_order ?? 0;
          nextNames[category.id] = category.name;
          nextNames[category.name.trim().toLowerCase()] = category.name;
        });
        setCategorySort(nextSort);
        setCategoryNames(nextNames);
      }

      if (!resellersRes.error) {
        setResellerCount((resellersRes.data ?? []).length);
      }

      setLoadingDefaults(false);
    };

    void load();
    return () => {
      isMounted = false;
    };
  }, [reloadKey]);

  const serviceRows = useMemo(
    () =>
      services.map((service) => {
        const row = rows[service.id] ?? EMPTY_ROW;
        // Pantalla de configuración: precio reseller NORMAL (sobre el precio
        // regular), sin el recorte de una promoción de precio en curso.
        const effectivePrice = computeEffectivePrice({ price: service.promo_regular_price ?? service.price }, {
          custom_price: parseNumber(row.custom_price),
          discount_percent: parseNumber(row.discount_percent),
        });

        return { service, row, effectivePrice };
      }),
    [services, rows],
  );

  const hasResellerPrice = (row: DefaultRow) => row.custom_price.trim() !== '' || row.discount_percent.trim() !== '';

  const counts = useMemo(() => ({
    all: serviceRows.length,
    unset: serviceRows.filter(({ row }) => !hasResellerPrice(row)).length,
    set: serviceRows.filter(({ row }) => hasResellerPrice(row)).length,
    hidden: serviceRows.filter(({ service }) => !service.is_available).length,
  }), [serviceRows]);

  // Agrupados por categoría (en el orden de Categorías) y, dentro, por grupo
  // de variantes, nombre y precio.
  const groupedRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    const visible = serviceRows.filter(({ service, row }) => {
      if (filter === 'unset' && hasResellerPrice(row)) return false;
      if (filter === 'set' && !hasResellerPrice(row)) return false;
      if (filter === 'hidden' && service.is_available) return false;
      if (!query) return true;
      return [service.name, service.group_name, service.category, service.account_type, service.plan_type]
        .some((v) => (v || '').toLowerCase().includes(query));
    });
    // La categoría puede venir como id o como nombre, y con distinta
    // mayúscula ("streaming" / "Streaming"): se unifica en un solo grupo.
    const groups = new Map<string, typeof visible>();
    visible.forEach((item) => {
      const raw = (item.service.category || '').trim();
      const label = categoryNames[raw] || categoryNames[raw.toLowerCase()]
        || (raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Sin categoría');
      const list = groups.get(label) ?? [];
      list.push(item);
      groups.set(label, list);
    });
    return Array.from(groups.entries())
      .sort(([a], [b]) => (categorySort[a] ?? 999) - (categorySort[b] ?? 999) || a.localeCompare(b))
      .map(([label, items]) => ({
        label,
        items: [...items].sort((x, y) =>
          (x.service.group_name || x.service.name).localeCompare(y.service.group_name || y.service.name)
          || (x.service.promo_regular_price ?? x.service.price) - (y.service.promo_regular_price ?? y.service.price)
          || x.service.name.localeCompare(y.service.name)),
      }));
  }, [serviceRows, search, filter, categoryNames, categorySort]);

  const handleFieldChange = (serviceId: string, field: 'custom_price' | 'discount_percent', value: string) => {
    setRows((prev) => ({
      ...prev,
      [serviceId]: {
        ...(prev[serviceId] ?? EMPTY_ROW),
        [field]: value,
      },
    }));
  };

  const overridesByServiceId = useMemo(() => {
    const map: Record<string, { custom_price: number | null; discount_percent: number | null }> = {};
    Object.entries(rows).forEach(([serviceId, row]) => {
      map[serviceId] = {
        custom_price: parseNumber(row.custom_price),
        discount_percent: parseNumber(row.discount_percent),
      };
    });
    return map;
  }, [rows]);

  /** Misma salida que el botón "Copiar precios" de la comparativa del
   * reseller: se reutiliza buildDefaultPriceCatalogMessage, usando aquí el
   * precio efectivo configurado para los resellers como precio de la lista. */
  const handleCopyPrices = async () => {
    const message = buildDefaultPriceCatalogMessage(visibleServices, overridesByServiceId, categorySort, rate);
    if (!message) {
      toast.error('No hay precios para copiar.');
      return;
    }

    setCopying(true);
    try {
      await navigator.clipboard.writeText(message);
      toast.success('Precios de resellers copiados al portapapeles');
    } catch (error) {
      console.error('[ResellerPricingSection] Clipboard copy failed:', error);
      toast.error('No se pudo copiar al portapapeles.');
    } finally {
      setCopying(false);
    }
  };

  /** Mismo catálogo completo de arriba, pero sin ningún override de reseller
   * (overridesByServiceId vacío) — el precio regular de venta tal cual está
   * cargado en cada servicio, para mandarle a un cliente particular. */
  const handleCopyRegularPrices = async () => {
    const message = buildDefaultPriceCatalogMessage(visibleServices, {}, categorySort, rate);
    if (!message) {
      toast.error('No hay precios para copiar.');
      return;
    }

    setCopyingRegular(true);
    try {
      await navigator.clipboard.writeText(message);
      toast.success('Precios regulares copiados al portapapeles');
    } catch (error) {
      console.error('[ResellerPricingSection] Clipboard copy failed:', error);
      toast.error('No se pudo copiar al portapapeles.');
    } finally {
      setCopyingRegular(false);
    }
  };

  const handleSaveAll = async () => {
    if (services.length === 0) return;

    setSavingAll(true);
    try {
      const defaultsPayload = services.map((service) => {
        const row = rows[service.id] ?? EMPTY_ROW;
        return {
          service_id: service.id,
          custom_price: parseNumber(row.custom_price),
          discount_percent: parseNumber(row.discount_percent),
        };
      });

      // Defaults tal cual estaban antes de guardar, para poder decirle a cada
      // reseller cuánto costaba el producto antes del cambio.
      const { data: previousDefaultsData, error: previousDefaultsError } = await supabase
        .from('reseller_price_defaults')
        .select('service_id, custom_price, discount_percent');
      if (previousDefaultsError) {
        throw new Error(previousDefaultsError.message);
      }
      const previousDefaults = ((previousDefaultsData ?? []) as Array<{ service_id: string; custom_price: number | null; discount_percent: number | null }>).map(
        (row) => ({ product_id: row.service_id, custom_price: row.custom_price, discount_percent: row.discount_percent }),
      );

      const { error: defaultsError } = await supabase
        .from('reseller_price_defaults' as any)
        .upsert(defaultsPayload, { onConflict: 'service_id' });

      if (defaultsError) {
        throw new Error(defaultsError.message);
      }

      const { data: rolesData, error: rolesError } = await supabase
        .from('user_roles')
        .select('user_id')
        .eq('role', 'reseller' as any);

      if (rolesError) {
        throw new Error(rolesError.message);
      }

      const resellerIds = ((rolesData ?? []) as Array<{ user_id: string }>).map((r) => r.user_id);

      let priceChanges: ResellerPriceChange[] = [];

      if (resellerIds.length > 0) {
        const { data: existingRows, error: existingError } = await supabase
          .from('reseller_prices')
          .select('reseller_id, service_id, custom_price, discount_percent')
          .in('reseller_id', resellerIds);

        if (existingError) {
          throw new Error(existingError.message);
        }

        const existingByKey = new Map(
          (
            (existingRows ?? []) as Array<{
              reseller_id: string;
              service_id: string;
              custom_price: number | null;
              discount_percent: number | null;
            }>
          ).map((r) => [`${r.reseller_id}::${r.service_id}`, r]),
        );

        const inserts: Array<{ reseller_id: string; service_id: string; custom_price: number | null; discount_percent: number | null }> = [];
        const updatesByService: Array<{ service_id: string; custom_price: number | null; discount_percent: number | null; resellerIds: string[] }> = [];

        for (const payload of defaultsPayload) {
          const resellersToUpdate: string[] = [];
          for (const resellerId of resellerIds) {
            const existing = existingByKey.get(`${resellerId}::${payload.service_id}`);
            if (existing) {
              resellersToUpdate.push(resellerId);
            } else {
              inserts.push({ reseller_id: resellerId, ...payload });
            }
          }
          if (resellersToUpdate.length > 0) {
            updatesByService.push({ ...payload, resellerIds: resellersToUpdate });
          }
        }

        const updateResults = await Promise.all(
          updatesByService.map((update) =>
            supabase
              .from('reseller_prices')
              .update({ custom_price: update.custom_price, discount_percent: update.discount_percent })
              .eq('service_id', update.service_id)
              .in('reseller_id', update.resellerIds),
          ),
        );
        const failedUpdate = updateResults.find((r) => r.error);
        if (failedUpdate?.error) {
          throw new Error(failedUpdate.error.message);
        }

        if (inserts.length > 0) {
          const { error } = await supabase.from('reseller_prices').insert(inserts);
          if (error) throw new Error(error.message);
        }

        priceChanges = computeResellerPriceChanges({
          // Los defaults se definen sobre el precio REGULAR: durante una
          // promoción de precio, `price` es el promo y daría un aviso falso.
          products: services.map((service) => ({ id: service.id, price: service.promo_regular_price ?? service.price })),
          resellerIds,
          previousDefaults,
          nextDefaults: defaultsPayload.map((payload) => ({ product_id: payload.service_id, ...payload })),
        });
      }

      setRows((prev) => {
        const next = { ...prev };
        defaultsPayload.forEach((payload) => {
          const existing = next[payload.service_id] ?? EMPTY_ROW;
          next[payload.service_id] = {
            id: existing.id,
            custom_price: existing.custom_price,
            discount_percent: existing.discount_percent,
          };
        });
        return next;
      });

      toast.success(
        resellerIds.length > 0
          ? `Precios aplicados a ${resellerIds.length} reseller${resellerIds.length === 1 ? '' : 's'}`
          : 'Precios guardados. Se aplicarán a los resellers que agregues.',
      );

      await sendResellerPriceChangePush('streaming', priceChanges);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Error desconocido guardando precios');
    } finally {
      setSavingAll(false);
    }
  };

  const loading = servicesLoading || loadingDefaults;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-[#07070f]/80 p-4 text-sm text-muted-foreground">
        Define un precio o descuento por servicio y se aplicará automáticamente a{' '}
        <span className="text-foreground font-semibold">
          {resellerCount === null ? 'todos los resellers' : `los ${resellerCount} reseller${resellerCount === 1 ? '' : 's'} activos`}
        </span>
        . Ya no es necesario configurar precios uno por uno desde Usuarios.
      </div>


      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647086]" aria-hidden="true" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar servicio, plan o categoría"
            aria-label="Buscar"
            className="h-[38px] w-full rounded-[11px] border border-[#283042] bg-white/[0.03] pl-9 pr-3 text-[13px] text-white outline-none placeholder:text-[#647086] focus:border-[#1a8cff]"
          />
        </div>
        <div className="flex w-full gap-1.5 overflow-x-auto [scrollbar-width:none] sm:w-auto [&::-webkit-scrollbar]:hidden">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              aria-pressed={filter === f.value}
              className={`inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-semibold transition ${
                filter === f.value ? 'border-[#2563eb] bg-[#2563eb] text-white' : 'border-[#283042] bg-white/[0.03] text-[#cbd5e1] hover:bg-white/[0.07]'
              }`}
            >
              {f.label}
              <small className={filter === f.value ? 'text-white/80' : 'text-[#647086]'}>{counts[f.value]}</small>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => void handleCopyRegularPrices()}
          disabled={copyingRegular || loading || services.length === 0}
          className="admin-btn inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 text-white hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60 px-6"
        >
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          {copyingRegular ? 'Copiando...' : 'Copiar precios regulares'}
        </button>
        <button
          type="button"
          onClick={() => void handleCopyPrices()}
          disabled={copying || loading || services.length === 0}
          className="admin-btn inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 text-white hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60 px-6"
        >
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          {copying ? 'Copiando...' : 'Copiar precios de reseller'}
        </button>
        <button
          type="button"
          onClick={() => void handleSaveAll()}
          disabled={savingAll || loading || services.length === 0}
          className="admin-btn rounded-xl bg-primary text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60 px-6"
        >
          {savingAll ? 'Aplicando...' : 'Aplicar a todos los resellers'}
        </button>
      </div>

      <div className="admin-table-card">
        <table>
          <thead>
            <tr>
              <th>Servicio</th>
              <th>Precio regular</th>
              <th>Precio para resellers</th>
              <th>Descuento %</th>
              <th>Precio efectivo</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={5} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  Cargando precios...
                </td>
              </tr>
            )}
            {!loading && serviceRows.length === 0 && (
              <tr>
                <td colSpan={5} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  No hay servicios cargados.
                </td>
              </tr>
            )}
            {!loading && serviceRows.length > 0 && groupedRows.length === 0 && (
              <tr>
                <td colSpan={5} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  Ningún servicio coincide con la búsqueda o el filtro.
                </td>
              </tr>
            )}
            {!loading &&
              groupedRows.map((group) => [
                <tr key={`group-${group.label}`} className="pricing-group">
                  <td colSpan={5} data-l="" className="!bg-white/[0.02] !py-2 !justify-start !text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-[#98a1b3]">
                    {group.label} <span className="ml-1 font-medium normal-case tracking-normal text-[#647086]">· {group.items.length}</span>
                  </td>
                </tr>,
                ...group.items.map(({ service, row, effectivePrice }) => (
                <tr key={service.id} className={service.is_available ? undefined : 'opacity-70'}>
                  <td data-l="Servicio" className="tname">
                    {service.name}
                    {!service.is_available && (
                        <span className="ml-1.5 inline-flex rounded-full border border-[#283042] px-1.5 py-px align-middle text-[10.5px] font-semibold text-[#98a1b3]">Oculto en tienda</span>
                      )}
                    {service.is_upcoming && (
                      <span className="ml-1.5 inline-flex rounded-full border border-amber-400/30 px-1.5 py-px align-middle text-[10.5px] font-semibold text-amber-300">Próximamente</span>
                    )}
                  </td>
                  <td data-l="Precio regular" className="tnum">
                    {formatCurrency(service.promo_regular_price ?? service.price)}
                    {service.promo_regular_price != null && (
                      <span className="block text-xs text-amber-300">En promo: {formatCurrency(service.price)}</span>
                    )}
                  </td>
                  <td data-l="Precio para resellers">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.custom_price}
                      onChange={(e) => handleFieldChange(service.id, 'custom_price', e.target.value)}
                      placeholder="Ej. 12.99"
                      className="inl"
                    />
                  </td>
                  <td data-l="Descuento %">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      value={row.discount_percent}
                      onChange={(e) => handleFieldChange(service.id, 'discount_percent', e.target.value)}
                      placeholder="Ej. 15"
                      className="inl"
                    />
                  </td>
                  <td data-l="Precio efectivo" className="tnum tname">{formatCurrency(effectivePrice)}</td>
                </tr>
                )),
              ])}
          </tbody>
        </table>
      </div>
    </div>
  );
}
