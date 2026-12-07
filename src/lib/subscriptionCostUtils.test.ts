import { describe, expect, it } from 'vitest';
import { calculateSubscriptionProfit, classifySubscriptionCost, findProviderCostForSubscription, resolveServiceCostPerProfile } from './subscriptionCostUtils';
import type { ServiceRowData } from '@/types/serviceRowData';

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

  it('does not apply a profile cost linked to a different subscription', () => {
    const providerCosts = [
      {
        id: 'cost-1',
        service_name: 'HBO Max',
        cost_per_account: null,
        cost_per_profile: 5,
        profiles_per_account: null,
        tipo: 'profile',
        is_active: true,
        service_id: 'srv-2',
        linked_subscription_id: 'other-sub',
      },
    ];

    const result = classifySubscriptionCost('sub-1', 'srv-2', null, providerCosts);

    expect(result).toBeNull();
  });

  it('applies a generic (unlinked) profile cost to any subscription of that service', () => {
    const providerCosts = [
      {
        id: 'cost-1',
        service_name: 'HBO Max',
        cost_per_account: null,
        cost_per_profile: 5,
        profiles_per_account: null,
        tipo: 'profile',
        is_active: true,
        service_id: 'srv-2',
      },
    ];

    const result = classifySubscriptionCost('sub-1', 'srv-2', null, providerCosts);

    expect(result).toEqual({ costPerProfile: 5, source: 'profile-generic' });
  });

  it('does not classify an account-type cost when the subscription has no assigned account email', () => {
    const providerCosts = [
      {
        id: 'cost-1',
        service_name: 'Netflix',
        cost_per_account: 12,
        cost_per_profile: 3,
        profiles_per_account: 4,
        tipo: 'account',
        is_active: true,
        service_id: 'srv-1',
        account_email: 'cuenta@proveedor.com',
      },
    ];

    const result = classifySubscriptionCost('sub-1', 'srv-1', null, providerCosts);

    expect(result).toBeNull();
  });

  it('classifies an account-type cost once the subscription has a matching assigned email', () => {
    const providerCosts = [
      {
        id: 'cost-1',
        service_name: 'Netflix',
        cost_per_account: 12,
        cost_per_profile: 3,
        profiles_per_account: 4,
        tipo: 'account',
        is_active: true,
        service_id: 'srv-1',
        account_email: 'cuenta@proveedor.com',
      },
    ];

    const result = classifySubscriptionCost('sub-1', 'srv-1', 'Cuenta@Proveedor.com', providerCosts);

    expect(result).toEqual({ costPerProfile: 3, source: 'account' });
  });

  it('prioritizes the frozen custom_price over the current reseller rate', () => {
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
    const resellerPrices = [{ user_id: 'user-1', service_id: 'srv-1', custom_price: 20 }];
    const services = [{ id: 'srv-1', name: 'Netflix', price: 10, plan_type: null }];
    const frozenSubscription: ServiceRowData = { ...subscription, custom_price: 15 };

    const result = calculateSubscriptionProfit(frozenSubscription, providerCosts, resellerPrices, services);

    expect(result).toBe(12);
  });

  it('subtracts the full recorded combo cost from the charged price, including cents and discounts', () => {
    const combo = { ...subscription, custom_price: 4.75 };
    const costs = { [combo.id]: { subscription_id: combo.id, cost_usd: 2.60, recorded_cost_usd: 1.65, component_count: 2 } };
    expect(calculateSubscriptionProfit(combo, [], [], [], [], null, costs)).toBeCloseTo(3.10);
    expect(calculateSubscriptionProfit(combo, [], [], [], [], null, {
      [combo.id]: { ...costs[combo.id], cost_usd: null, recorded_cost_usd: null },
    })).toBeNull();
  });

  it('uses the approved amount when estimating a triple combo', () => {
    const combo = { ...subscription, custom_price: 8 };
    const costs = { [combo.id]: { subscription_id: combo.id, cost_usd: 3.10, recorded_cost_usd: null, component_count: 3 } };
    expect(calculateSubscriptionProfit(combo, [], [], [], [], null, costs, 4.75)).toBeCloseTo(1.65);
  });

  it('uses only generic costs for a combo component without access information', () => {
    const base = { service_name: 'Perfil correct', service_id: 'component-1', profiles_per_account: 1, cost_per_account: 6,
      cost_per_profile: 6, tipo: 'profile', is_active: true };
    const costs = [
      { ...base, id: 'other-sale', linked_subscription_id: 'other-sale' },
      { ...base, id: 'other-inventory', inventory_profile_id: 'other-profile' },
      { ...base, id: 'other-account', tipo: 'account', provider_account_id: 'other-account' },
    ];
    expect(resolveServiceCostPerProfile('component-1', 'Perfil correct', costs)).toBeNull();
    expect(resolveServiceCostPerProfile('component-1', 'Perfil correct', [
      ...costs, { ...base, id: 'generic', tipo: 'account', cost_per_account: 9, cost_per_profile: null, profiles_per_account: 6 },
    ])).toBeCloseTo(1.50);
  });
});
