// Cálculo de ganancia: fuente ÚNICA compartida entre el panel admin (Ventas,
// Suscripciones — vía re-exports en src/lib/subscriptionCostUtils.ts y
// src/lib/sales/*) y la Edge Function profit-api, que expone la misma
// "Ganancia real" a la billetera web del dueño.
//
// Por eso este archivo NO importa nada (ni '@/…' ni URLs de Deno): tiene que
// poder cargarse igual desde Vite y desde Deno. Cualquier cambio en cómo se
// calcula un precio o un costo va acá, no en una copia aparte.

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
  inventory_profile_id?: string | null;
  provider_account_id?: string | null;
}

export interface ClassifiedCost {
  costPerProfile: number;
  source: 'profile-linked' | 'profile-generic' | 'account';
}

export interface ComboSubscriptionCost {
  subscription_id: string;
  cost_usd: number | null;
  recorded_cost_usd: number | null;
  component_count: number;
}

export type ComboCostsBySubscription = Record<string, ComboSubscriptionCost>;

export interface ComboItemEntry {
  combo_service_id: string;
  included_service_id: string;
}

/** Una suscripción solo cuenta como venta una vez que el pago fue aprobado
 * por un admin (`active`) o verificado por el flujo legacy (`confirmed`).
 * Antes de esto, `pending_approval` puede terminar rechazada o nunca
 * aprobada, y contaminaba el historial de ventas con compras que no
 * llegaron a concretarse (ver useMonthlyMetrics.ts, que ya usaba este
 * mismo criterio solo para los totales de dinero). */
export const APPROVED_SALES_STATUSES = ['active', 'confirmed'] as const;

export function isApprovedSalesStatus(status: string): boolean {
  return (APPROVED_SALES_STATUSES as readonly string[]).includes(status);
}

/** Pedidos gaming con pago aprobado: ahí ya hubo ingreso real del cliente y,
 * si se cargó, costo real pagado al proveedor (ver
 * gaming_provider_costs.linked_order_id, creado al aprobar el pedido — ver
 * gamingOrderService.ts). */
export const APPROVED_GAMING_STATUSES = ['processing', 'delivered'] as const;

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

// Legacy combo rows without assigned access can use an unbound catalog cost.
export function resolveServiceCostPerProfile(
  serviceId: string,
  serviceName: string,
  providerCosts: ProviderCostEntry[],
): number | null {
  const name = serviceName.trim().toLowerCase();
  const generic = providerCosts.filter((cost) => cost.is_active && !cost.linked_subscription_id
    && !cost.inventory_profile_id && !cost.provider_account_id && !cost.account_email?.trim());
  const profile = generic.find((cost) => cost.tipo === 'profile' && cost.service_id === serviceId && cost.cost_per_profile != null);
  if (profile) return Number(profile.cost_per_profile);

  const account = generic.find((cost) => cost.tipo === 'account' && (
    cost.service_id === serviceId || (!cost.service_id && name && cost.service_name.trim().toLowerCase() === name)
  ) && (cost.cost_per_profile != null || (cost.cost_per_account != null && (cost.profiles_per_account ?? 0) > 0)));
  if (!account) return null;
  return account.cost_per_profile != null ? Number(account.cost_per_profile) : Number(account.cost_per_account) / Number(account.profiles_per_account);
}

// Devuelve el costo por perfil de ESTA venta puntual, o null si todavía no
// se puede clasificar (sin cuenta asignada, sin costo propio ni genérico
// para el servicio). Antes había un fallback de matching difuso por nombre
// que nunca devolvía null — una venta sin clasificar se veía como ganancia
// = precio completo. Ver classifySubscriptionCost para las reglas exactas.
export function getSubscriptionProviderCost(
  subscription: { id: string; service_id?: string | null },
  providerCosts: ProviderCostEntry[],
  decryptedEmailById: Record<string, string>,
  comboItems: ComboItemEntry[] = [],
  serviceNameById: Record<string, string> = {},
  comboCosts: ComboCostsBySubscription = {},
): number | null {
  const deliveredCombo = comboCosts[subscription.id];
  if (deliveredCombo) {
    return deliveredCombo.recorded_cost_usd ?? deliveredCombo.cost_usd;
  }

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
          providerCosts,
        );
        if (perProfile === null) return null;
        total += perProfile;
      }
      return total;
    }
  }

  const resolvedAccountEmail = decryptedEmailById[subscription.id] || null;
  const classified = classifySubscriptionCost(
    subscription.id,
    subscription.service_id,
    resolvedAccountEmail,
    providerCosts,
  );
  return classified ? classified.costPerProfile : null;
}

export function getSubscriptionValue(
  subscription: { user_id: string; service_id?: string | null; service_name: string; custom_price?: number | null; is_trial?: boolean | null },
  servicePricesById: Record<string, number>,
  servicePrices: Record<string, number>,
  resellerPriceMap: Record<string, number>,
): number {
  // Prueba gratuita: no es una venta real todavía, vale $0 sin importar el
  // precio de catálogo/reseller (ver is_trial en subscriptions). Las
  // consultas que alimentan esta función ya la excluyen de raíz
  // (useSalesData.ts), pero se deja explícito acá para que la función no
  // dependa de que el llamador haya filtrado bien.
  if (subscription.is_trial) return 0;

  // Precio realmente cobrado en esta venta puntual (código promocional,
  // crédito acumulado, o precio manual del admin) — igual prioridad que
  // calculateSubscriptionProfit() en subscriptionCostUtils.ts. Sin esto,
  // "Ventas" recalculaba el ingreso contra el precio de reseller/catálogo
  // VIGENTE HOY en vez del que efectivamente se cobró, sobreestimando
  // cualquier venta con descuento o precio manual.
  if (subscription.custom_price !== null && subscription.custom_price !== undefined) {
    return Number(subscription.custom_price);
  }

  const resellerKey = subscription.service_id
    ? `${subscription.user_id}::${subscription.service_id}`
    : null;
  const resellerPrice = resellerKey ? resellerPriceMap[resellerKey] : undefined;
  if (resellerPrice !== undefined) return resellerPrice;

  if (subscription.service_id && servicePricesById[subscription.service_id] !== undefined) {
    return servicePricesById[subscription.service_id];
  }

  return servicePrices[subscription.service_name.toLowerCase()] || 0;
}

export interface GamingOrderRow {
  id: string;
  unit_price: number;
  custom_price: number | null;
  quantity: number;
  created_at: string;
}

export interface GamingCostRow {
  linked_order_id: string | null;
  cost_per_unit: number;
}

export interface GamingSalesEntry {
  order_id: string;
  created_at: string;
  revenue: number;
  cost: number;
  /** false = el pedido todavía no tiene costo de proveedor cargado. */
  cost_recorded: boolean;
}

export function summarizeGamingSales(orders: GamingOrderRow[], costs: GamingCostRow[]) {
  const costByOrderId = new Map<string, number>();
  costs.forEach((c) => {
    if (!c.linked_order_id) return;
    costByOrderId.set(c.linked_order_id, (costByOrderId.get(c.linked_order_id) ?? 0) + Number(c.cost_per_unit));
  });

  let revenue = 0;
  let cost = 0;
  let costedOrdersCount = 0;
  const entries: GamingSalesEntry[] = orders.map((o) => {
    const orderRevenue = (o.custom_price ?? o.unit_price) * o.quantity;
    const orderCost = costByOrderId.get(o.id);
    revenue += orderRevenue;
    if (orderCost !== undefined) {
      cost += orderCost;
      if (orderCost > 0) costedOrdersCount += 1;
    }
    return {
      order_id: o.id,
      created_at: o.created_at,
      revenue: orderRevenue,
      cost: orderCost ?? 0,
      cost_recorded: orderCost !== undefined,
    };
  });

  return {
    revenue,
    cost,
    profit: revenue - cost,
    ordersCount: orders.length,
    costedOrdersCount,
    entries,
  };
}

/** Suma solo las entradas gaming creadas dentro de [startDate, endDate). */
export function sumGamingEntriesInRange(entries: GamingSalesEntry[], startDate: Date, endDate: Date) {
  return entries.reduce((acc, entry) => {
    const created = new Date(entry.created_at);
    if (created < startDate || created >= endDate) return acc;
    acc.revenue += entry.revenue;
    acc.cost += entry.cost;
    return acc;
  }, { revenue: 0, cost: 0 });
}

/** Costo total de las cuentas de proveedor activas (lo que hoy resta el panel
 * de Ventas contra el valor de las suscripciones activas). */
export function getActiveProviderCostTotal(providerCosts: Array<{ is_active: boolean; cost_per_account?: number | null }>): number {
  return providerCosts
    .filter((c) => c.is_active)
    .reduce((sum, c) => sum + (c.cost_per_account ?? 0), 0);
}

// Ganancia real de TODO el negocio (tarjeta "Ganancia real" de Ventas):
// streaming (suscripciones activas, snapshot de todo lo activo ahora mismo,
// no depende de cuándo se vendió porque es valor recurrente) + gaming
// (recargas y gift cards del mes seleccionado, porque cada una es una venta
// puntual de una fecha).
export function computeBusinessProfit(
  streaming: { revenue: number; providerCost: number },
  gaming: { revenue: number; cost: number },
) {
  const revenue = streaming.revenue + gaming.revenue;
  const providerCost = streaming.providerCost + gaming.cost;
  const profit = revenue - providerCost;
  const margin = revenue === 0 ? 0 : (profit / revenue) * 100;
  return { revenue, providerCost, profit, margin };
}
