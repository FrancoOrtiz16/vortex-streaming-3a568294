import type { ServiceRowData } from '@/types/serviceRowData';

export interface ProviderCostEntry {
  id: string;
  service_name: string;
  cost_per_account: number | null;
  cost_per_profile: number | null;
  profiles_per_account: number | null;
  tipo: string | null;
  is_active: boolean;
  service_id?: string | null;
  account_email?: string | null;
  linked_subscription_id?: string | null;
}

export interface ClassifiedCost {
  costPerProfile: number;
  source: 'profile-linked' | 'profile-generic' | 'account';
}

// Fuente única de "¿esta suscripción puntual tiene un costo real clasificado?".
// Nunca hace matching difuso por nombre de servicio: eso mezclaba el costo de
// ventas y servicios distintos y hacía que una venta nueva, sin cuenta ni
// costo propio asignado todavía, mostrara una ganancia inventada.
export function classifySubscriptionCost(
  subscriptionId: string,
  serviceId: string | null | undefined,
  resolvedAccountEmail: string | null | undefined,
  providerCosts: ProviderCostEntry[],
): ClassifiedCost | null {
  const linked = providerCosts.find(
    (cost) => cost.is_active && cost.tipo === 'profile' && cost.linked_subscription_id === subscriptionId
  );
  if (linked && linked.cost_per_profile != null) {
    return { costPerProfile: Number(linked.cost_per_profile), source: 'profile-linked' };
  }

  if (serviceId) {
    const generic = providerCosts.find(
      (cost) =>
        cost.is_active &&
        cost.tipo === 'profile' &&
        cost.service_id === serviceId &&
        !cost.linked_subscription_id
    );
    if (generic && generic.cost_per_profile != null) {
      return { costPerProfile: Number(generic.cost_per_profile), source: 'profile-generic' };
    }
  }

  const email = resolvedAccountEmail?.trim().toLowerCase();
  if (email) {
    const account = providerCosts.find(
      (cost) =>
        cost.is_active &&
        cost.tipo === 'account' &&
        cost.account_email?.trim().toLowerCase() === email
    );
    if (account && account.cost_per_profile != null) {
      return { costPerProfile: Number(account.cost_per_profile), source: 'account' };
    }
  }

  return null;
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

export interface ComboItemEntry {
  combo_service_id: string;
  included_service_id: string;
}

// Costo por perfil "genérico" de un servicio, sin atarlo a una suscripción
// puntual — se usa para sumar el costo de cada componente de un combo.
// Prioriza una fila "Perfil directo" (tipo='profile') vinculada a ese
// service_id; si no hay, cae a una fila "Cuenta completa" (tipo='account')
// que matchee por nombre, dividiendo su costo entre los perfiles que
// soporta esa cuenta.
export function resolveServiceCostPerProfile(
  serviceId: string,
  serviceName: string,
  providerCosts: ProviderCostEntry[],
): number | null {
  const profileCost = providerCosts.find(
    (cost) => cost.is_active && cost.tipo === 'profile' && cost.service_id === serviceId
  );
  if (profileCost && profileCost.cost_per_profile != null) {
    return Number(profileCost.cost_per_profile) || 0;
  }

  const nameKey = serviceName?.toLowerCase() || '';
  const accountCost =
    providerCosts.find(
      (cost) => cost.is_active && cost.tipo === 'account' && cost.service_name?.toLowerCase() === nameKey
    ) ||
    providerCosts.find(
      (cost) =>
        cost.is_active &&
        cost.tipo === 'account' &&
        !!cost.service_name &&
        nameKey.includes(cost.service_name.toLowerCase())
    );

  if (accountCost && accountCost.cost_per_account != null && accountCost.profiles_per_account) {
    return Number(accountCost.cost_per_account) / Number(accountCost.profiles_per_account);
  }

  return null;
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
