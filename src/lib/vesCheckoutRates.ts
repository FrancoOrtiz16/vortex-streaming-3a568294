import type { CartDiscountLine, CartItem } from '@/store/cartStore';

export type VesCheckoutQuote = {
  id: string;
  regular_rate: number;
  purchase_rate: number;
  expires_at: string;
};

const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function getVesCheckoutTotals(
  items: CartItem[],
  totalUsd: number,
  discounts: CartDiscountLine[],
  regularRate: number,
  purchaseRate: number,
) {
  let renewals = 0;
  let quantityEligible = 0;
  let eligibleRenewals = 0;
  for (const { product, quantity } of items) {
    const lineUsd = product.price * quantity;
    if (product.renewal) renewals += lineUsd;
    if (product.bundle_promo_id || product.product_type === 'gaming_topup') continue;
    quantityEligible += lineUsd;
    if (product.renewal) eligibleRenewals += lineUsd;
  }
  const quantityDiscount = discounts.find((line) => line.key === 'quantity')?.amount ?? 0;
  const quantityDiscountRatio = quantityEligible > 0 ? Math.min(quantityDiscount / quantityEligible, 1) : 0;
  const renewalDiscount = quantityDiscountRatio * eligibleRenewals;
  const renewalUsd = Math.min(totalUsd, Math.max(0, renewals - renewalDiscount));
  const purchaseUsd = Math.max(0, totalUsd - renewalUsd);
  const renewalVes = roundMoney(renewalUsd * regularRate);
  const purchaseVes = regularRate === purchaseRate
    ? roundMoney(roundMoney(totalUsd * regularRate) - renewalVes)
    : roundMoney(purchaseUsd * purchaseRate);
  return {
    totalVes: roundMoney(renewalVes + purchaseVes),
    purchaseVes,
    renewalVes,
    savingsVes: purchaseRate < regularRate ? roundMoney(Math.max(0, roundMoney(purchaseUsd * regularRate) - purchaseVes)) : 0,
    quantityDiscountRatio,
  };
}
