import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Search } from 'lucide-react';
import { formatCurrency } from '@/lib/priceFormat';
import { computeResellerPriceChanges, sendResellerPriceChangePush, type ResellerPriceChange } from '@/lib/resellerPriceChangeNotice';
import { toast } from 'sonner';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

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
  { value: 'all', label: 'Todas' },
  { value: 'unset', label: 'Sin precio reseller' },
  { value: 'set', label: 'Con precio reseller' },
  { value: 'hidden', label: 'Ocultas en tienda' },
];

interface PricingGamingProduct {
  id: string;
  game_name: string;
  package_name: string;
  price: number;
  is_available: boolean;
  sort_order: number | null;
}

const parseNumber = (value: string) => {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

export function GamingResellerPricingSection() {
  // Todas las recargas, también las ocultas en la tienda (el store
  // compartido de la tienda solo trae las visibles).
  const [products, setProducts] = useState<PricingGamingProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<PricingFilter>('all');
  const [rows, setRows] = useState<Record<string, DefaultRow>>({});
  const [loadingDefaults, setLoadingDefaults] = useState(true);
  const [resellerCount, setResellerCount] = useState<number | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  const [reloadKey, setReloadKey] = useState(0);

  useRealtimeRefresh('admin-gaming-reseller-pricing', ['gaming_reseller_price_defaults', 'gaming_products', 'user_roles'], () => setReloadKey((k) => k + 1));

  useEffect(() => {
    let isMounted = true;
    void supabase
      .from('gaming_products')
      .select('id, game_name, package_name, price, is_available, sort_order')
      .order('game_name', { ascending: true })
      .order('sort_order', { ascending: true })
      .then(({ data, error }) => {
        if (!isMounted) return;
        if (error) toast.error('Error cargando las recargas');
        else setProducts(((data ?? []) as PricingGamingProduct[]).map((p) => ({ ...p, price: Number(p.price) || 0 })));
        setProductsLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    let isMounted = true;

    const load = async () => {
      setLoadingDefaults(true);

      const [defaultsRes, resellersRes] = await Promise.all([
        supabase.from('gaming_reseller_price_defaults').select('id,gaming_product_id,custom_price,discount_percent'),
        supabase.from('user_roles').select('user_id').eq('role', 'reseller' as any),
      ]);

      if (!isMounted) return;

      if (defaultsRes.error) {
        toast.error('Error cargando precios de revendedores gaming');
      } else {
        const nextRows: Record<string, DefaultRow> = {};
        (defaultsRes.data ?? []).forEach((row: any) => {
          nextRows[row.gaming_product_id] = {
            id: row.id,
            custom_price: row.custom_price !== null ? String(row.custom_price) : '',
            discount_percent: row.discount_percent !== null ? String(row.discount_percent) : '',
          };
        });
        setRows(nextRows);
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

  const productRows = useMemo(
    () =>
      products.map((product) => {
        const row = rows[product.id] ?? EMPTY_ROW;
        const customPrice = parseNumber(row.custom_price);
        const discountPercent = parseNumber(row.discount_percent);
        const effectivePrice =
          customPrice !== null
            ? customPrice
            : discountPercent !== null
            ? product.price * (1 - discountPercent / 100)
            : product.price;

        return { product, row, effectivePrice };
      }),
    [products, rows],
  );

  const hasResellerPrice = (row: { custom_price: string; discount_percent: string }) =>
    row.custom_price.trim() !== '' || row.discount_percent.trim() !== '';

  const counts = useMemo(() => ({
    all: productRows.length,
    unset: productRows.filter(({ row }) => !hasResellerPrice(row)).length,
    set: productRows.filter(({ row }) => hasResellerPrice(row)).length,
    hidden: productRows.filter(({ product }) => !product.is_available).length,
  }), [productRows]);

  // Agrupadas por juego, en orden de denominación.
  const groupedRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    const visible = productRows.filter(({ product, row }) => {
      if (filter === 'unset' && hasResellerPrice(row)) return false;
      if (filter === 'set' && !hasResellerPrice(row)) return false;
      if (filter === 'hidden' && product.is_available) return false;
      if (!query) return true;
      return `${product.game_name} ${product.package_name}`.toLowerCase().includes(query);
    });
    const groups = new Map<string, typeof visible>();
    visible.forEach((item) => {
      const list = groups.get(item.product.game_name) ?? [];
      list.push(item);
      groups.set(item.product.game_name, list);
    });
    return Array.from(groups.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, items]) => ({
        label,
        items: [...items].sort((x, y) => (x.product.sort_order ?? 0) - (y.product.sort_order ?? 0) || x.product.price - y.product.price),
      }));
  }, [productRows, search, filter]);

  const handleFieldChange = (productId: string, field: 'custom_price' | 'discount_percent', value: string) => {
    setRows((prev) => ({
      ...prev,
      [productId]: {
        ...(prev[productId] ?? EMPTY_ROW),
        [field]: value,
      },
    }));
  };

  const handleSaveAll = async () => {
    if (products.length === 0) return;

    setSavingAll(true);
    try {
      const defaultsPayload = products.map((product) => {
        const row = rows[product.id] ?? EMPTY_ROW;
        return {
          gaming_product_id: product.id,
          custom_price: parseNumber(row.custom_price),
          discount_percent: parseNumber(row.discount_percent),
        };
      });

      // Defaults tal cual estaban antes de guardar, para poder decirle a cada
      // reseller cuánto costaba el producto antes del cambio.
      const { data: previousDefaultsData, error: previousDefaultsError } = await supabase
        .from('gaming_reseller_price_defaults')
        .select('gaming_product_id, custom_price, discount_percent');
      if (previousDefaultsError) {
        throw new Error(previousDefaultsError.message);
      }
      const previousDefaults = ((previousDefaultsData ?? []) as Array<{ gaming_product_id: string; custom_price: number | null; discount_percent: number | null }>).map(
        (row) => ({ product_id: row.gaming_product_id, custom_price: row.custom_price, discount_percent: row.discount_percent }),
      );

      const { error: defaultsError } = await supabase
        .from('gaming_reseller_price_defaults' as any)
        .upsert(defaultsPayload, { onConflict: 'gaming_product_id' });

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
          .from('gaming_reseller_prices')
          .select('reseller_id, gaming_product_id, custom_price, discount_percent')
          .in('reseller_id', resellerIds);

        if (existingError) {
          throw new Error(existingError.message);
        }

        const existingByKey = new Map(
          ((existingRows ?? []) as Array<{
            reseller_id: string;
            gaming_product_id: string;
            custom_price: number | null;
            discount_percent: number | null;
          }>).map((r) => [`${r.reseller_id}::${r.gaming_product_id}`, r]),
        );

        const inserts: Array<{ reseller_id: string; gaming_product_id: string; custom_price: number | null; discount_percent: number | null }> = [];
        const updatesByProduct: Array<{ gaming_product_id: string; custom_price: number | null; discount_percent: number | null; resellerIds: string[] }> = [];

        for (const payload of defaultsPayload) {
          const resellersToUpdate: string[] = [];
          for (const resellerId of resellerIds) {
            const key = `${resellerId}::${payload.gaming_product_id}`;
            const existing = existingByKey.get(key);
            if (existing) {
              resellersToUpdate.push(resellerId);
            } else {
              inserts.push({ reseller_id: resellerId, ...payload });
            }
          }
          if (resellersToUpdate.length > 0) {
            updatesByProduct.push({ ...payload, resellerIds: resellersToUpdate });
          }
        }

        const updateResults = await Promise.all(
          updatesByProduct.map((update) =>
            supabase
              .from('gaming_reseller_prices')
              .update({ custom_price: update.custom_price, discount_percent: update.discount_percent })
              .eq('gaming_product_id', update.gaming_product_id)
              .in('reseller_id', update.resellerIds),
          ),
        );
        const failedUpdate = updateResults.find((r) => r.error);
        if (failedUpdate?.error) {
          throw new Error(failedUpdate.error.message);
        }

        if (inserts.length > 0) {
          const { error } = await supabase.from('gaming_reseller_prices').insert(inserts);
          if (error) throw new Error(error.message);
        }

        priceChanges = computeResellerPriceChanges({
          products: products.map((product) => ({ id: product.id, price: product.price })),
          resellerIds,
          previousDefaults,
          nextDefaults: defaultsPayload.map((payload) => ({ product_id: payload.gaming_product_id, ...payload })),
        });
      }

      setRows((prev) => {
        const next = { ...prev };
        defaultsPayload.forEach((payload) => {
          const existing = next[payload.gaming_product_id] ?? EMPTY_ROW;
          next[payload.gaming_product_id] = {
            id: existing.id,
            custom_price: existing.custom_price,
            discount_percent: existing.discount_percent,
          };
        });
        return next;
      });

      await sendResellerPriceChangePush('gaming', priceChanges);

      toast.success(
        resellerIds.length > 0
          ? `Precios aplicados a ${resellerIds.length} reseller${resellerIds.length === 1 ? '' : 's'}`
          : 'Precios guardados. Se aplicarán a los resellers que agregues.',
      );
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Error desconocido guardando precios');
    } finally {
      setSavingAll(false);
    }
  };

  const loading = productsLoading || loadingDefaults;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-[#07070f]/80 p-4 text-sm text-muted-foreground">
        Define un precio o descuento por denominación de recarga y se aplicará automáticamente a{' '}
        <span className="text-foreground font-semibold">
          {resellerCount === null ? 'todos los resellers' : `los ${resellerCount} reseller${resellerCount === 1 ? '' : 's'} activos`}
        </span>
        .
      </div>


      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647086]" aria-hidden="true" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar juego o recarga"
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

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void handleSaveAll()}
          disabled={savingAll || loading || products.length === 0}
          className="admin-btn rounded-xl bg-primary text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60 px-6"
        >
          {savingAll ? 'Aplicando...' : 'Aplicar a todos los resellers'}
        </button>
      </div>

      <div className="admin-table-card">
        <table>
          <thead>
            <tr>
              <th>Recarga</th>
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
            {!loading && productRows.length === 0 && (
              <tr>
                <td colSpan={5} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  No hay recargas cargadas.
                </td>
              </tr>
            )}
            {!loading && productRows.length > 0 && groupedRows.length === 0 && (
              <tr>
                <td colSpan={5} data-l="" className="px-4 py-8 text-center text-muted-foreground">
                  Ninguna recarga coincide con la búsqueda o el filtro.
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
                ...group.items.map(({ product, row, effectivePrice }) => (
                <tr key={product.id} className={product.is_available ? undefined : 'opacity-70'}>
                  <td data-l="Recarga" className="tname">
                    {product.package_name}
                    {!product.is_available && (
                        <span className="ml-1.5 inline-flex rounded-full border border-[#283042] px-1.5 py-px align-middle text-[10.5px] font-semibold text-[#98a1b3]">Oculto en tienda</span>
                      )}
                  </td>
                  <td data-l="Precio regular" className="tnum">{formatCurrency(product.price)}</td>
                  <td data-l="Precio para resellers">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.custom_price}
                      onChange={(e) => handleFieldChange(product.id, 'custom_price', e.target.value)}
                      placeholder="Ej. 1.20"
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
                      onChange={(e) => handleFieldChange(product.id, 'discount_percent', e.target.value)}
                      placeholder="Ej. 15"
                      className="inl"
                    />
                  </td>
                  <td data-l="Precio efectivo" className="tnum">{formatCurrency(effectivePrice)}</td>
                </tr>
                )),
              ])}
          </tbody>
        </table>
      </div>
    </div>
  );
}
