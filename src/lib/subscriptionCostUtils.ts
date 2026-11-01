import type { ServiceRowData } from '@/types/serviceRowData';
import {
  classifySubscriptionCost,
  resolveServiceCostPerProfile,
  type ComboItemEntry,
  type ProviderCostEntry,
} from '../../supabase/functions/_shared/profitCore';

// La clasificación de costos vive en profitCore.ts (compartida con la Edge
// Function profit-api); se re-exporta acá para no cambiar los imports.
export {
  classifySubscriptionCost,
  resolveServiceCostPerProfile,
  type ClassifiedCost,
  type ComboItemEntry,
  type ProviderCostEntry,
} from '../../supabase/functions/_shared/profitCore';

export interface ProviderAccountEntry {
  service_name: string;
  credential_email: string | null;
}

export interface ResellerPriceEntry {
  user_id: string;
  service_id: string;
  custom_price: number | null;
}

export interface ServiceCatalogEntry {
  id: string;
  name: string;
  price: number;
  plan_type: string | null;
}

export function findProviderCostForSubscription(
  subscription: ServiceRowData,
  providerCosts: ProviderCostEntry[],
  providerAccounts: ProviderAccountEntry[],
  activeSubscriptionCountByEmail: Record<string, number>,
): ProviderCostEntry | null {
  const email = subscription.credential_email?.trim().toLowerCase() || '';

  if (subscription.service_id) {
    const profileCost = providerCosts.find(
      (cost) => cost.is_active && cost.tipo === 'profile' && cost.service_id === subscription.service_id
    );
    if (profileCost) return profileCost;
  }

  if (email) {
    let accountCost = providerCosts.find(
      (cost) =>
        cost.is_active &&
        cost.tipo === 'account' &&
        (cost as any).credential_email?.trim().toLowerCase() === email
    );

    if (!accountCost) {
      const accountEntry = providerAccounts.find((acc) => acc.credential_email?.trim().toLowerCase() === email);
      if (accountEntry) {
        accountCost = providerCosts.find(
          (cost) =>
            cost.is_active &&
            cost.tipo === 'account' &&
            cost.service_name?.toLowerCase() === accountEntry.service_name?.toLowerCase()
        );
      }
    }

    if (accountCost) return accountCost;
  }

  const exactCost = providerCosts.find(
    (cost) => cost.is_active && cost.service_name?.toLowerCase() === subscription.service_name?.toLowerCase()
  );
  if (exactCost) return exactCost;

  return providerCosts.find(
    (cost) => cost.is_active && subscription.service_name?.toLowerCase().includes(cost.service_name?.toLowerCase() || '')
  ) || null;
}

export function calculateSubscriptionProfit(
  subscription: ServiceRowData,
  providerCosts: ProviderCostEntry[],
  resellerPrices: ResellerPriceEntry[],
  services: ServiceCatalogEntry[],
  comboItems: ComboItemEntry[] = [],
  resolvedAccountEmail?: string | null,
): number | null {
  if (!subscription.service_id) return null;

  const includedServiceIds = comboItems
    .filter((ci) => ci.combo_service_id === subscription.service_id)
    .map((ci) => ci.included_service_id);

  let costPerProfile: number;

  if (includedServiceIds.length > 0) {
    // Es un combo: el costo real es la suma del costo por perfil de cada
    // servicio que lo compone (ya registrados por separado en Costos de
    // Proveedor), no un número aparte que haya que anotar y mantener a mano.
    let total = 0;
    for (const includedId of includedServiceIds) {
      const includedName = services.find((s) => s.id === includedId)?.name ?? '';
      const perProfile = resolveServiceCostPerProfile(includedId, includedName, providerCosts);
      // Si falta el costo de algún componente, no se puede calcular el
      // costo real del combo — mejor no mostrar nada que mostrar un
      // número incompleto.
      if (perProfile === null) return null;
      total += perProfile;
    }
    costPerProfile = total;
  } else {
    const classified = classifySubscriptionCost(
      subscription.id,
      subscription.service_id,
      resolvedAccountEmail,
      providerCosts
    );
    if (!classified) return null;
    costPerProfile = classified.costPerProfile;
  }

  // Prueba gratuita: la ganancia es directamente el costo en negativo, sin
  // importar custom_price/tarifa de reseller/catálogo — no es una venta
  // real todavía (ver is_trial en subscriptions).
  if (subscription.is_trial) {
    return 0 - costPerProfile;
  }

  // Precio realmente cobrado por esta venta puntual: el congelado al momento
  // de la venta (custom_price) es más preciso que la tarifa de reseller
  // vigente hoy, que puede haber cambiado desde entonces.
  if (subscription.custom_price != null) {
    return Number(subscription.custom_price) - costPerProfile;
  }

  const resellerPrice = resellerPrices.find(
    (row) => row.user_id === subscription.user_id && row.service_id === subscription.service_id
  );

  if (
    resellerPrice &&
    resellerPrice.custom_price !== null &&
    resellerPrice.custom_price !== undefined
  ) {
    return Number(resellerPrice.custom_price) - costPerProfile;
  }

  const servicePrice = services.find((service) => service.id === subscription.service_id)?.price;
  if (typeof servicePrice !== 'number') return null;

  return servicePrice - costPerProfile;
}
