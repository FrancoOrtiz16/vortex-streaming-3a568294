import { useEffect, useMemo, useState } from 'react';
import { ResellerPricingBoard, type PricingBoardGroup, type PricingFilter } from './reseller-pricing/ResellerPricingBoard';
import { supabase } from '@/integrations/supabase/client';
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
  // Valores tal como están guardados, para marcar lo que cambió sin aplicar.
  const [originalRows, setOriginalRows] = useState<Record<string, DefaultRow>>({});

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
        setOriginalRows(nextRows);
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

      setOriginalRows(rows);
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


  const sameRow = (a?: DefaultRow, b?: DefaultRow) =>
    (a?.custom_price ?? '').trim() === (b?.custom_price ?? '').trim()
    && (a?.discount_percent ?? '').trim() === (b?.discount_percent ?? '').trim();
  const dirtyIds = useMemo(() => {
    const ids = new Set<string>();
    new Set([...Object.keys(rows), ...Object.keys(originalRows)]).forEach((id) => {
      if (!sameRow(rows[id], originalRows[id])) ids.add(id);
    });
    return ids;
  }, [rows, originalRows]);

  const boardGroups: PricingBoardGroup[] = groupedRows.map((group) => ({
    label: group.label,
    items: group.items.map(({ product, row, effectivePrice }) => ({
      id: product.id,
      title: product.package_name,
      subtitle: null,
      regularPrice: product.price,
      hidden: !product.is_available,
      row,
      effectivePrice,
    })),
  }));

  const averageDiscount = useMemo(() => {
    const configured = productRows.map((r) => ({ ...r, regular: r.product.price })).filter(({ row }) => hasResellerPrice(row));
    const values = configured
      .map(({ effectivePrice, regular }) => (regular > 0 ? Math.max(0, 1 - effectivePrice / regular) * 100 : null))
      .filter((v): v is number => v !== null);
    return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
  }, [productRows]);

  const loading = productsLoading || loadingDefaults;

  return (
    <ResellerPricingBoard
      title="Precios de recargas para resellers"
      resellerCount={resellerCount}
      itemNoun={{ one: 'recarga', many: 'recargas' }}
      loading={loading}
      groups={boardGroups}
      totalItems={counts.all}
      counts={counts}
      filter={filter}
      onFilterChange={setFilter}
      filterLabels={{ all: 'Todas', unset: 'Sin precio reseller', set: 'Con precio reseller', hidden: 'Ocultas en tienda' }}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Buscar juego o recarga"
      averageDiscount={averageDiscount}
      dirtyIds={dirtyIds}
      onFieldChange={handleFieldChange}
      onDiscard={() => setRows(originalRows)}
      onSave={() => void handleSaveAll()}
      saving={savingAll}
      extraActions={null}
    />
  );
}
