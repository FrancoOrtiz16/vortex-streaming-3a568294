import type { SalesSubscription, ProviderCost } from '@/hooks/sales/useSalesData';
import { classifySubscriptionCost, resolveServiceCostPerProfile, type ComboItemEntry } from '@/lib/subscriptionCostUtils';

// Devuelve el costo por perfil de ESTA venta puntual, o null si todavía no
// se puede clasificar (sin cuenta asignada, sin costo propio ni genérico
// para el servicio). Antes había un fallback de matching difuso por nombre
// que nunca devolvía null — una venta sin clasificar se veía como ganancia
// = precio completo. Ver classifySubscriptionCost para las reglas exactas.
export function getProviderCost(
  subscription: SalesSubscription & { service_id?: string | null },
  providerCosts: ProviderCost[],
  decryptedEmailById: Record<string, string>,
  comboItems: ComboItemEntry[] = [],
  serviceNameById: Record<string, string> = {},
): number | null {
  const subscriptionId = (subscription as any).id as string;

  // Combo: el costo real es la suma del costo por perfil de cada servicio
  // que lo compone, no un número aparte a mantener a mano.
  if (subscription.service_id) {
    const includedServiceIds = comboItems
      .filter((ci) => ci.combo_service_id === subscription.service_id)
      .map((ci) => ci.included_service_id);

    if (includedServiceIds.length > 0) {
      let total = 0;
      for (const includedId of includedServiceIds) {
        const perProfile = resolveServiceCostPerProfile(
          includedId,
          serviceNameById[includedId] ?? '',
          providerCosts as any,
        );
        if (perProfile === null) return null;
        total += perProfile;
      }
      return total;
    }
  }

  const resolvedAccountEmail = decryptedEmailById[subscriptionId] || null;
  const classified = classifySubscriptionCost(
    subscriptionId,
    subscription.service_id,
    resolvedAccountEmail,
    providerCosts as any,
  );
  return classified ? classified.costPerProfile : null;
}
