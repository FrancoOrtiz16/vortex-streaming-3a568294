import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import type { GamingCatalogPriceRow } from '@/components/reseller/resellerGamingCatalogMessage';
import {
  applyGamingResellerPriceEntry,
  mergeGamingResellerPriceRows,
  type GamingResellerPriceOverrideRow,
} from '@/lib/gamingResellerPricing';

interface UseResellerGamingCatalogPricesResult {
  rows: GamingCatalogPriceRow[];
  loading: boolean;
  saveSalePrice: (gamingProductId: string, salePrice: number | null) => Promise<boolean>;
  refresh: () => Promise<void>;
}

export default function useResellerGamingCatalogPrices(): UseResellerGamingCatalogPricesResult {
  const { user } = useAuth();
  const [rows, setRows] = useState<GamingCatalogPriceRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user?.id) {
      setRows([]);
      setLoading(false);
      return;
    }

    setLoading(true);

    const [productsRes, defaultsRes, overridesRes, salePricesRes] = await Promise.all([
      supabase
        .from('gaming_products')
        .select('id, game_name, package_name, price')
        .eq('is_available', true)
        .order('game_name', { ascending: true })
        .order('sort_order', { ascending: true }),
      supabase.from('gaming_reseller_price_defaults').select('gaming_product_id, custom_price, discount_percent'),
      supabase
        .from('gaming_reseller_prices')
        .select('gaming_product_id, custom_price, discount_percent')
        .eq('reseller_id', user.id),
      supabase
        .from('gaming_reseller_catalog_prices')
        .select('gaming_product_id, sale_price')
        .eq('reseller_id', user.id),
    ]);

    type ProductRow = { id: string; game_name: string; package_name: string; price: number | null };
    type SalePriceRow = { gaming_product_id: string; sale_price: number };

    const products = (productsRes.data ?? []) as ProductRow[];

    const basePrices: Record<string, number> = {};
    products.forEach((product) => {
      basePrices[product.id] = Number(product.price ?? 0);
    });

    const mergedEntries = mergeGamingResellerPriceRows(
      (defaultsRes.data ?? []) as GamingResellerPriceOverrideRow[],
      (overridesRes.data ?? []) as GamingResellerPriceOverrideRow[],
    );
    const configuredPrices: Record<string, number> = {};
    Object.keys(basePrices).forEach((productId) => {
      configuredPrices[productId] = applyGamingResellerPriceEntry(mergedEntries[productId], basePrices[productId]);
    });

    const salePriceByProduct = new Map<string, number>(
      ((salePricesRes.data ?? []) as SalePriceRow[]).map((row) => [row.gaming_product_id, Number(row.sale_price)]),
    );

    const nextRows: GamingCatalogPriceRow[] = products.map((product) => ({
      productId: product.id,
      gameName: product.game_name,
      packageName: product.package_name,
      configuredPrice: configuredPrices[product.id] ?? Number(product.price ?? 0),
      salePrice: salePriceByProduct.get(product.id) ?? null,
    }));

    setRows(nextRows);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSalePrice = useCallback(
    async (gamingProductId: string, salePrice: number | null) => {
      if (!user?.id) return false;

      if (salePrice === null) {
        const { error } = await supabase
          .from('gaming_reseller_catalog_prices')
          .delete()
          .eq('reseller_id', user.id)
          .eq('gaming_product_id', gamingProductId);

        if (error) {
          console.error('[useResellerGamingCatalogPrices] delete error:', error);
          return false;
        }
      } else {
        const { error } = await supabase
          .from('gaming_reseller_catalog_prices')
          .upsert(
            { reseller_id: user.id, gaming_product_id: gamingProductId, sale_price: salePrice },
            { onConflict: 'reseller_id,gaming_product_id' },
          );

        if (error) {
          console.error('[useResellerGamingCatalogPrices] save error:', error);
          return false;
        }
      }

      setRows((prev) => prev.map((row) => (row.productId === gamingProductId ? { ...row, salePrice } : row)));
      return true;
    },
    [user?.id],
  );

  return { rows, loading, saveSalePrice, refresh: load };
}
