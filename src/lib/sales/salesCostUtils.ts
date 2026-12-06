import type { SalesSubscription, ProviderCost } from '@/hooks/sales/useSalesData';
import { getSubscriptionProviderCost, type ComboCostsBySubscription, type ComboItemEntry, type ProviderCostEntry } from '../../../supabase/functions/_shared/profitCore';

// Costo por perfil de ESTA venta puntual, o null si todavía no se puede
// clasificar. La regla vive en profitCore.ts (compartida con la Edge
// Function profit-api, que expone la misma ganancia a la billetera).
export function getProviderCost(
  subscription: SalesSubscription & { service_id?: string | null },
  providerCosts: ProviderCost[],
  decryptedEmailById: Record<string, string>,
  comboItems: ComboItemEntry[] = [],
  serviceNameById: Record<string, string> = {},
  comboCosts: ComboCostsBySubscription = {},
): number | null {
  return getSubscriptionProviderCost(
    subscription,
    providerCosts as ProviderCostEntry[],
    decryptedEmailById,
    comboItems,
    serviceNameById,
    comboCosts,
  );
}
