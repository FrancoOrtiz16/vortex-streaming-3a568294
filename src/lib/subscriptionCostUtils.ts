import type { ServiceRowData } from '@/components/admin/ServiceRow';

export interface ProviderCostEntry {
  id: string;
  service_name: string;
  cost_per_account: number | null;
  cost_per_profile: number | null;
  profiles_per_account: number | null;
  tipo: string | null;
  is_active: boolean;
  service_id?: string | null;
  credential_email?: string | null;
}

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
): number | null {
  if (!subscription.service_id) return null;

  const providerCost = providerCosts.find(
    (cost) =>
      cost.is_active &&
      cost.tipo === 'profile' &&
      cost.service_id === subscription.service_id
  );

  if (!providerCost || providerCost.cost_per_profile == null) return null;

  const costPerProfile = Number(providerCost.cost_per_profile) || 0;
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
