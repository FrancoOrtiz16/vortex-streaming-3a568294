import { describe, expect, it } from 'vitest';
import { calculateSubscriptionProfit, findProviderCostForSubscription } from './subscriptionCostUtils';
import type { ServiceRowData } from '@/components/admin/ServiceRow';

describe('subscriptionCostUtils', () => {
  const subscription: ServiceRowData = {
    id: 'sub-1',
    user_id: 'user-1',
    service_name: 'Netflix',
    status: 'active',
    next_renewal: null,
    last_renewal: null,
    credential_email: 'client@example.com',
    credential_password: null,
    profile_name: null,
    profile_pin: null,
    client_label: 'Client',
    service_id: 'srv-1',
  };

  it('finds the provider cost for a subscription by service id', () => {
    const providerCosts = [
      {
        id: 'cost-1',
        service_name: 'Netflix',
        cost_per_account: null,
        cost_per_profile: 3,
        profiles_per_account: null,
        tipo: 'profile',
        is_active: true,
        service_id: 'srv-1',
      },
    ];

    const result = findProviderCostForSubscription(subscription, providerCosts, [], {});

    expect(result?.id).toBe('cost-1');
  });

  it('calculates the profit using the reseller custom price when present', () => {
    const providerCosts = [
      {
        id: 'cost-1',
        service_name: 'Netflix',
        cost_per_account: null,
        cost_per_profile: 3,
        profiles_per_account: null,
        tipo: 'profile',
        is_active: true,
        service_id: 'srv-1',
      },
    ];

    const resellerPrices = [{ user_id: 'user-1', service_id: 'srv-1', custom_price: 15 }];
    const services = [{ id: 'srv-1', name: 'Netflix', price: 10, plan_type: null }];

    const result = calculateSubscriptionProfit(subscription, providerCosts, resellerPrices, services);

    expect(result).toBe(12);
  });
});
