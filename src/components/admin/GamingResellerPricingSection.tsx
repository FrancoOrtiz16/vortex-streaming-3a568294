import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useGamingProducts } from '@/hooks/useGamingProducts';
import { toast } from 'sonner';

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

const parseNumber = (value: string) => {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

const formatCurrency = (value: number) => `$${value.toFixed(2)}`;

export function GamingResellerPricingSection() {
  const { products, loading: productsLoading } = useGamingProducts();
  const [rows, setRows] = useState<Record<string, DefaultRow>>({});
  const [loadingDefaults, setLoadingDefaults] = useState(true);
  const [resellerCount, setResellerCount] = useState<number | null>(null);
  const [savingAll, setSavingAll] = useState(false);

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
  }, []);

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

      if (resellerIds.length > 0) {
        const { data: existingRows, error: existingError } = await supabase
          .from('gaming_reseller_prices')
          .select('reseller_id, gaming_product_id')
          .in('reseller_id', resellerIds);

        if (existingError) {
          throw new Error(existingError.message);
        }

        const existingKeys = new Set(
          ((existingRows ?? []) as Array<{ reseller_id: string; gaming_product_id: string }>).map(
            (r) => `${r.reseller_id}::${r.gaming_product_id}`,
          ),
        );

        const inserts: Array<{ reseller_id: string; gaming_product_id: string; custom_price: number | null; discount_percent: number | null }> = [];
        const updatesByProduct: Array<{ gaming_product_id: string; custom_price: number | null; discount_percent: number | null; resellerIds: string[] }> = [];

        for (const payload of defaultsPayload) {
          const resellersToUpdate: string[] = [];
          for (const resellerId of resellerIds) {
            if (existingKeys.has(`${resellerId}::${payload.gaming_product_id}`)) {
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

      {/* Mobile Card Layout */}
      <div className="md:hidden space-y-3">
        {loading && (
          <div className="px-4 py-8 text-center text-muted-foreground text-sm">Cargando precios...</div>
        )}
        {!loading && productRows.length === 0 && (
          <div className="px-4 py-8 text-center text-muted-foreground text-sm">No hay recargas disponibles.</div>
        )}
        {!loading &&
          productRows.map(({ product, row, effectivePrice }) => (
            <div key={product.id} className="rounded-xl border border-white/10 bg-[#07070f]/80 p-3 space-y-3">
              <h3 className="font-semibold text-foreground text-sm">{product.game_name} - {product.package_name}</h3>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Precio regular</label>
                <div className="text-sm text-muted-foreground">{formatCurrency(product.price)}</div>
              </div>
              <div>
                <label htmlFor={`custom-${product.id}`} className="text-xs text-muted-foreground block mb-1">
                  Precio para resellers
                </label>
                <input
                  id={`custom-${product.id}`}
                  type="number"
                  step="0.01"
                  min="0"
                  value={row.custom_price}
                  onChange={(e) => handleFieldChange(product.id, 'custom_price', e.target.value)}
                  placeholder="Ej. 1.20"
                  className="w-full rounded-lg border border-white/10 bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                />
              </div>
              <div>
                <label htmlFor={`discount-${product.id}`} className="text-xs text-muted-foreground block mb-1">
                  Descuento %
                </label>
                <input
                  id={`discount-${product.id}`}
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  value={row.discount_percent}
                  onChange={(e) => handleFieldChange(product.id, 'discount_percent', e.target.value)}
                  placeholder="Ej. 15"
                  className="w-full rounded-lg border border-white/10 bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Precio efectivo</label>
                <div className="text-sm font-semibold text-foreground">{formatCurrency(effectivePrice)}</div>
              </div>
            </div>
          ))}
      </div>

      {/* Desktop Table Layout */}
      <div className="hidden md:block overflow-x-auto rounded-3xl border border-white/10 bg-[#07070f]/80 p-1">
        <table className="w-full min-w-[760px] table-auto text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-[0.16em] text-muted-foreground">
              <th className="px-4 py-3">Recarga</th>
              <th className="px-4 py-3">Precio regular</th>
              <th className="px-4 py-3">Precio para resellers</th>
              <th className="px-4 py-3">Descuento %</th>
              <th className="px-4 py-3">Precio efectivo</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  Cargando precios...
                </td>
              </tr>
            )}
            {!loading && productRows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  No hay recargas disponibles.
                </td>
              </tr>
            )}
            {!loading &&
              productRows.map(({ product, row, effectivePrice }) => (
                <tr key={product.id} className="border-t border-white/10">
                  <td className="px-4 py-3 align-top text-foreground">{product.game_name} - {product.package_name}</td>
                  <td className="px-4 py-3 align-top text-muted-foreground">{formatCurrency(product.price)}</td>
                  <td className="px-4 py-3 align-top">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.custom_price}
                      onChange={(e) => handleFieldChange(product.id, 'custom_price', e.target.value)}
                      placeholder="Ej. 1.20"
                      className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </td>
                  <td className="px-4 py-3 align-top">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      value={row.discount_percent}
                      onChange={(e) => handleFieldChange(product.id, 'discount_percent', e.target.value)}
                      placeholder="Ej. 15"
                      className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </td>
                  <td className="px-4 py-3 align-top text-foreground font-semibold">{formatCurrency(effectivePrice)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
