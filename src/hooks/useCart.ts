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
  addToCart,
  removeFromCart,
  setCartItemQuantity,
  clearCart,
  CartProduct,
  initCartForUser,
} from '@/store/cartStore';

export function useCart() {
  const { user, isAdmin } = useAuth();

  useEffect(() => {
    initCartForUser(user?.id ?? null, isAdmin);
  }, [user?.id, isAdmin]);

  const items = useSyncExternalStore(subscribeCart, getCartItems);
  const count = useSyncExternalStore(subscribeCart, getCartCount);
  const total = useSyncExternalStore(subscribeCart, getCartTotal);
  const subtotal = useSyncExternalStore(subscribeCart, getCartSubtotal);
  const discount = useSyncExternalStore(subscribeCart, getCartDiscount);

  return {
    items,
    count,
    total,
    subtotal,
    discount,
    addItem: (product: CartProduct) => addToCart(product),
    removeItem: (key: string) => removeFromCart(key),
    setQuantity: (key: string, quantity: number) => setCartItemQuantity(key, quantity),
    clear: () => clearCart(),
  };
}
