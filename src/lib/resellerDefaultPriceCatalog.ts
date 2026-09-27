import { buildPriceListBlock, type CatalogPriceRow } from '@/components/reseller/resellerCatalogMessage';
import { DEFAULT_TEMPLATES, getDurationLabel, renderMessageTemplate } from '@/components/reseller/resellerMessageTemplates';
import type { Service } from '@/hooks/useServices';
import { resolveResellerUnitPrice } from '@/lib/resellerPricing';

export interface DefaultPriceOverride {
  custom_price: number | null;
  discount_percent: number | null;
}

/** custom_price manda si está cargado; si no, se aplica el descuento; si
 * tampoco hay, el precio de catálogo tal cual — mismo orden que ya usaba
 * ResellerPricingSection.tsx antes de este archivo. Durante una promoción de
 * precio rige la misma regla que en la tienda (resolveResellerUnitPrice): el
 * descuento se calcula sobre el precio regular y nunca supera al promo. */
export const computeEffectivePrice = (
  service: Pick<Service, 'price'> & Partial<Pick<Service, 'promo_regular_price'>>,
  override?: DefaultPriceOverride | null,
): number =>
  resolveResellerUnitPrice(
    override ? { service_id: null, ...override } : undefined,
    service.price,
    service.promo_regular_price ?? null,
  );

/**
 * Arma el mensaje de catálogo con el precio efectivo aplicado a los
 * servicios activos, usando el override que se le pase por
 * `overridesByServiceId` (los descuentos de reseller_price_defaults para
 * "Copiar precios de reseller", o `{}` para "Copiar precios regulares" —
 * así sale el precio regular de venta, sin ningún descuento de reseller;
 * ambos botones en ResellerPricingSection.tsx). Se comparte para que
 * cualquier pantalla que quiera copiar esta misma lista no vuelva a
 * calcular el precio efectivo a su manera.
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
