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
