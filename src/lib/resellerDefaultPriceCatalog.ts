import { buildPriceListBlock, type CatalogPriceRow } from '@/components/reseller/resellerCatalogMessage';
import { DEFAULT_TEMPLATES, getDurationLabel, renderMessageTemplate } from '@/components/reseller/resellerMessageTemplates';
import type { Service } from '@/hooks/useServices';

export interface DefaultPriceOverride {
  custom_price: number | null;
  discount_percent: number | null;
}

/** custom_price manda si está cargado; si no, se aplica el descuento; si
 * tampoco hay, el precio de catálogo tal cual — mismo orden que ya usaba
 * ResellerPricingSection.tsx antes de este archivo. */
export const computeEffectivePrice = (
  service: Pick<Service, 'price'>,
  override?: DefaultPriceOverride | null,
): number => {
  if (!override) return service.price;
  if (override.custom_price !== null) return override.custom_price;
  if (override.discount_percent !== null) return service.price * (1 - override.discount_percent / 100);
  return service.price;
};

/**
 * Arma el mismo mensaje de catálogo que copia el botón "Copiar precios" de
 * Precios de Revendedores: precio efectivo aplicado a los servicios activos,
 * usando el override que se le pase por `overridesByServiceId` (los
 * descuentos de reseller_price_defaults para un cliente reseller, o `{}`
 * para un cliente particular — así sale el precio regular de venta, sin
 * ningún descuento de reseller; ver PurchaseReferencesSection.tsx). Se
 * comparte para que cualquier pantalla que quiera copiar esta misma lista
 * no vuelva a calcular el precio efectivo a su manera.
 */
export const buildDefaultPriceCatalogMessage = (
  services: Service[],
  overridesByServiceId: Record<string, DefaultPriceOverride>,
  categorySortByName: Record<string, number>,
  rate: number,
): string | null => {
  const catalogRows: CatalogPriceRow[] = services.map((service) => {
    const categoryName = service.category || 'Otros';
    return {
      serviceId: service.id,
      serviceName: service.name,
      groupName: service.group_name || service.name,
      categoryName,
      categorySortOrder: categorySortByName[categoryName] ?? Number.MAX_SAFE_INTEGER,
      serviceSortOrder: Number(service.sort_order ?? 0),
      durationLabel: service.plan_type?.trim() || getDurationLabel(service.duration_days) || null,
      configuredPrice: service.price,
      salePrice: computeEffectivePrice(service, overridesByServiceId[service.id]),
    };
  });

  const priceListBlock = buildPriceListBlock(catalogRows, rate);
  if (!priceListBlock) return null;

  return renderMessageTemplate(DEFAULT_TEMPLATES.price_catalog, {
    lista_precios: priceListBlock,
    tasa: rate.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  });
};
