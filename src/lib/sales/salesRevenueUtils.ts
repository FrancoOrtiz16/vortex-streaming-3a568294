export function getSubscriptionValue(
  subscription: { user_id: string; service_id?: string | null; service_name: string },
  servicePricesById: Record<string, number>,
  servicePrices: Record<string, number>,
  resellerPriceMap: Record<string, number>,
): number {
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
