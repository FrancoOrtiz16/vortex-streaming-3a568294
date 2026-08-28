import { useEffect } from 'react';
import { useSyncExternalStore } from 'react';
import { useAuth } from '@/hooks/useAuth';
import {
  subscribeCart,
  getCartItems,
  getCartCount,
  getCartTotal,
  getCartSubtotal,
  getCartDiscount,
  getCartDiscountSettings,
  getPromoOverride,
  setPromoOverride,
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
  const total = useSyncExternalStore(subscribeCart, getCartTotal);
  const subtotal = useSyncExternalStore(subscribeCart, getCartSubtotal);
  const discount = useSyncExternalStore(subscribeCart, getCartDiscount);
  const discountSettings = useSyncExternalStore(subscribeCart, getCartDiscountSettings);
  const promoOverride = useSyncExternalStore(subscribeCart, getPromoOverride);

  return {
    items,
    count,
    total,
    subtotal,
    discount,
    discountSettings,
    promoOverride,
    setPromoOverride,
    addItem: (product: CartProduct) => addToCart(product),
    removeItem: (key: string) => removeFromCart(key),
    setQuantity: (key: string, quantity: number) => setCartItemQuantity(key, quantity),
    clear: () => clearCart(),
    // Referencia estable (mismo import) para poder usarla en deps de useEffect sin loops.
    refreshPrices: refreshCartPrices,
  };
}
