import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import type { CatalogPriceRow } from '@/components/reseller/resellerCatalogMessage';
import { getDurationLabel } from '@/components/reseller/resellerMessageTemplates';

interface UseResellerCatalogPricesResult {
  rows: CatalogPriceRow[];
  loading: boolean;
  saveSalePrice: (serviceId: string, salePrice: number | null) => Promise<boolean>;
  refresh: () => Promise<void>;
}

type PriceOverrideRow = { service_id: string | null; custom_price: number | null; discount_percent: number | null };

/** Igual a la resolución de precio de reseller usada en ResellerDashboard: los
 * defaults globales se aplican primero, y el precio propio del reseller manda. */
const resolveConfiguredPrices = (
  basePrices: Record<string, number>,
  defaults: PriceOverrideRow[],
  overrides: PriceOverrideRow[],
): Record<string, number> => {
  const byService: Record<string, number> = { ...basePrices };

  const applyRows = (rows: PriceOverrideRow[]) => {
    rows.forEach((row) => {
      if (!row.service_id) return;
      if (row.custom_price !== null && row.custom_price !== undefined) {
        byService[row.service_id] = Number(row.custom_price);
        return;
      }
      if (row.discount_percent !== null && row.discount_percent !== undefined) {
        const base = basePrices[row.service_id];
        if (base !== undefined) {
          byService[row.service_id] = base * (1 - Number(row.discount_percent) / 100);
        }
      }
    });
  };

  applyRows(defaults);
  applyRows(overrides);

  return byService;
};

export default function useResellerCatalogPrices(): UseResellerCatalogPricesResult {
  const { user } = useAuth();
  const [rows, setRows] = useState<CatalogPriceRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user?.id) {
      setRows([]);
      setLoading(false);
      return;
    }

    setLoading(true);

    const [servicesRes, categoriesRes, defaultsRes, overridesRes, salePricesRes] = await Promise.all([
      supabase
        .from('services')
        .select('id, name, category, price, sort_order, group_name, plan_type, duration_days')
        .eq('is_available', true)
        .eq('is_upcoming', false),
      supabase.from('categories').select('name, sort_order'),
      supabase.from('reseller_price_defaults').select('service_id, custom_price, discount_percent'),
      supabase
        .from('reseller_prices')
        .select('service_id, custom_price, discount_percent')
        .eq('reseller_id', user.id),
      supabase.from('reseller_catalog_prices').select('service_id, sale_price').eq('reseller_id', user.id),
    ]);

    type ServiceRow = {
      id: string;
      name: string;
      category: string | null;
      price: number | null;
      sort_order: number | null;
      group_name: string | null;
      plan_type: string | null;
      duration_days: number | null;
    };
    type CategoryRow = { name: string; sort_order: number | null };
    type SalePriceRow = { service_id: string; sale_price: number };

    const services = (servicesRes.data ?? []) as ServiceRow[];
    const categorySortByName = new Map<string, number>(
      ((categoriesRes.data ?? []) as CategoryRow[]).map((category) => [category.name, category.sort_order ?? 0]),
    );

    const basePrices: Record<string, number> = {};
    services.forEach((service) => {
      basePrices[service.id] = Number(service.price ?? 0);
    });

    const configuredPrices = resolveConfiguredPrices(
      basePrices,
      (defaultsRes.data ?? []) as PriceOverrideRow[],
      (overridesRes.data ?? []) as PriceOverrideRow[],
    );

    const salePriceByService = new Map<string, number>(
      ((salePricesRes.data ?? []) as SalePriceRow[]).map((row) => [row.service_id, Number(row.sale_price)]),
    );

    const nextRows: CatalogPriceRow[] = services.map((service) => {
      const categoryName = service.category || 'Otros';
      const durationLabel = service.plan_type?.trim() || getDurationLabel(service.duration_days) || null;
      return {
        serviceId: service.id,
        serviceName: service.name,
        groupName: service.group_name || service.name,
        categoryName,
        categorySortOrder: categorySortByName.get(categoryName) ?? Number.MAX_SAFE_INTEGER,
        serviceSortOrder: Number(service.sort_order ?? 0),
        durationLabel,
        configuredPrice: configuredPrices[service.id] ?? Number(service.price ?? 0),
        salePrice: salePriceByService.get(service.id) ?? null,
      };
    });

    nextRows.sort((a, b) => a.categorySortOrder - b.categorySortOrder || a.serviceSortOrder - b.serviceSortOrder);

    setRows(nextRows);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSalePrice = useCallback(
    async (serviceId: string, salePrice: number | null) => {
      if (!user?.id) return false;

      if (salePrice === null) {
        const { error } = await supabase
          .from('reseller_catalog_prices')
          .delete()
          .eq('reseller_id', user.id)
          .eq('service_id', serviceId);

        if (error) {
          console.error('[useResellerCatalogPrices] delete error:', error);
          return false;
        }
      } else {
        const { error } = await supabase
          .from('reseller_catalog_prices')
          .upsert(
            { reseller_id: user.id, service_id: serviceId, sale_price: salePrice },
            { onConflict: 'reseller_id,service_id' },
          );

        if (error) {
          console.error('[useResellerCatalogPrices] save error:', error);
          return false;
        }
      }

      setRows((prev) => prev.map((row) => (row.serviceId === serviceId ? { ...row, salePrice } : row)));
      return true;
    },
    [user?.id],
  );

  return { rows, loading, saveSalePrice, refresh: load };
}
