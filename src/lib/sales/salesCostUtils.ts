import type { SalesSubscription, ProviderCost } from '@/hooks/sales/useSalesData';

export function getProviderCost(
  subscription: SalesSubscription & { service_id?: string | null },
  providerCosts: ProviderCost[],
  providerAccounts: Array<{ service_name: string; credential_email: string | null }>,
  decryptedEmailById: Record<string, string>,
  activeSubscriptionCountByEmail: Record<string, number>,
): number {
  const name = subscription.service_name?.toLowerCase() || '';
  const email = decryptedEmailById[(subscription as any).id] || '';

  const linkedCost = providerCosts.find(
    (c) => c.is_active && c.tipo === 'profile' && c.linked_subscription_id === (subscription as any).id
  );

  if (linkedCost) {
    return linkedCost.cost_per_profile ?? linkedCost.cost_per_account ?? 0;
  }

  const profileCost = subscription.service_id
    ? providerCosts.find(
        (c) => c.is_active && c.tipo === 'profile' && c.service_id === subscription.service_id
      )
    : null;

  if (profileCost) {
    return profileCost.cost_per_profile ?? profileCost.cost_per_account ?? 0;
  }

  let accountCost: ProviderCost | null = null;
  if (email) {
    const accountEntry = providerAccounts.find((acc) => acc.credential_email?.trim().toLowerCase() === email);
    if (accountEntry) {
      accountCost = providerCosts.find(
        (c) => c.is_active && c.tipo === 'account' && c.service_name?.toLowerCase() === accountEntry.service_name?.toLowerCase()
      ) || null;
    }
  }

  if (accountCost) {
    const activeCount = Math.max(1, activeSubscriptionCountByEmail[email] || 1);
    return (accountCost.cost_per_account ?? 0) / activeCount;
  }

  const exactCost = providerCosts.find(
    (c) => c.is_active && c.service_name?.toLowerCase() === name
  );
  if (exactCost) {
    return exactCost.cost_per_profile ?? exactCost.cost_per_account ?? 0;
  }

  const partialCost = providerCosts.find(
    (c) => c.is_active && name.includes(c.service_name?.toLowerCase() || '')
  );
  return partialCost ? (partialCost.cost_per_profile ?? partialCost.cost_per_account ?? 0) : 0;
}

export function buildActiveSubscriptionCountByEmail(
  subscriptions: SalesSubscription[],
  decryptedEmailById: Record<string, string>,
): Record<string, number> {
  const counts: Record<string, number> = {};
  subscriptions.forEach((sub) => {
    const email = decryptedEmailById[sub.id] || '';
    if (!email) return;
    if (sub.status === 'active' || sub.status === 'confirmed') {
      counts[email] = (counts[email] || 0) + 1;
    }
  });
  return counts;
}
