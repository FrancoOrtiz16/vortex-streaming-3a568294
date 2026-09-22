import { useEffect } from 'react';
import { useSyncExternalStore } from 'react';
import { useAuth } from '@/hooks/useAuth';
import {
  subscribeCart,
  getCartItems,
  getCartCount,
  getCartStreamingCount,
  getCartPromoEligibleCount,
  getCartTotal,
  getCartSubtotal,
  getCartDiscount,
  getCartDiscountBreakdown,
  getCartBundleSavings,
  getCartHasBundlePromo,
  getCartGamingCommission,
  getEffectiveDiscountPercentage,
  getCartDiscountSettings,
  getPromoOverride,
  setPromoOverride,
  getOwnerCreditPercentage,
  getOwnerCreditDecision,
  previewOwnerCreditEffectivePercentage,
  previewOwnerCreditHasBenefit,
  isCartUserReseller,
  applyOwnerCredit,
  deferOwnerCredit,
  addToCart,
  removeFromCart,
  setCartItemQuantity,
  clearCart,
  CartProduct,
  initCartForUser,
  refreshCartPrices,
} from '@/store/cartStore';

export function useCart() {
  const { user, isAdmin, isReseller } = useAuth();

  useEffect(() => {
    initCartForUser(user?.id ?? null, isAdmin, isReseller);
  }, [user?.id, isAdmin, isReseller]);

  const items = useSyncExternalStore(subscribeCart, getCartItems);
  const count = useSyncExternalStore(subscribeCart, getCartCount);
  const streamingCount = useSyncExternalStore(subscribeCart, getCartStreamingCount);
  const promoEligibleCount = useSyncExternalStore(subscribeCart, getCartPromoEligibleCount);
  const total = useSyncExternalStore(subscribeCart, getCartTotal);
  const subtotal = useSyncExternalStore(subscribeCart, getCartSubtotal);
  const discount = useSyncExternalStore(subscribeCart, getCartDiscount);
  const discountBreakdown = useSyncExternalStore(subscribeCart, getCartDiscountBreakdown);
  const bundleSavings = useSyncExternalStore(subscribeCart, getCartBundleSavings);
  const hasBundlePromo = useSyncExternalStore(subscribeCart, getCartHasBundlePromo);
  const gamingCommission = useSyncExternalStore(subscribeCart, getCartGamingCommission);
  const effectiveDiscountPercentage = useSyncExternalStore(subscribeCart, getEffectiveDiscountPercentage);
  const discountSettings = useSyncExternalStore(subscribeCart, getCartDiscountSettings);
  const promoOverride = useSyncExternalStore(subscribeCart, getPromoOverride);
  const ownerCreditPercentage = useSyncExternalStore(subscribeCart, getOwnerCreditPercentage);
  const ownerCreditDecision = useSyncExternalStore(subscribeCart, getOwnerCreditDecision);
  const ownerCreditEffectivePercentage = useSyncExternalStore(subscribeCart, previewOwnerCreditEffectivePercentage);
  const ownerCreditHasBenefit = useSyncExternalStore(subscribeCart, previewOwnerCreditHasBenefit);
  // Nombre distinto del `isReseller` que ya devuelven useAuth()/useResellerPrice()
  // para que un consumidor (CheckoutDialog) pueda usar ambos sin pisarse.
  const isCartReseller = useSyncExternalStore(subscribeCart, isCartUserReseller);

  return {
    items,
    count,
    streamingCount,
    promoEligibleCount,
    total,
    subtotal,
    discount,
    discountBreakdown,
    bundleSavings,
    hasBundlePromo,
    gamingCommission,
    effectiveDiscountPercentage,
    discountSettings,
    promoOverride,
    setPromoOverride,
    ownerCreditPercentage,
    ownerCreditEffectivePercentage,
    ownerCreditHasBenefit,
    ownerCreditDecision,
    isCartReseller,
    applyOwnerCredit,
    deferOwnerCredit,
    addItem: (product: CartProduct) => addToCart(product),
    removeItem: (key: string) => removeFromCart(key),
    setQuantity: (key: string, quantity: number) => setCartItemQuantity(key, quantity),
    clear: () => clearCart(),
    // Referencia estable (mismo import) para poder usarla en deps de useEffect sin loops.
    refreshPrices: refreshCartPrices,
  };
}
