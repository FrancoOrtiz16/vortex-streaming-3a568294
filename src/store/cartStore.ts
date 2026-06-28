export interface CartProduct {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  badge?: string;
  renewal?: boolean;
  subscription_id?: string;
  unique_service_id?: string;
  renewal_note?: string;
  expires_at?: string;
  duration_days?: number;
  cart_key?: string;
}

import { loadCartItemsFromStorage, saveCartItemsToStorage, subscribeCartStorage } from '@/lib/cartPersistence';

export interface CartItem {
  product: CartProduct;
  quantity: number;
}

let listeners: (() => void)[] = [];
let cartItems: CartItem[] = loadCartItemsFromStorage();
let discountMinItems = 2;
let discountPercentage = 0.1;
let discountSettingsLoaded = false;

async function loadDiscountSettings() {
  if (discountSettingsLoaded) return;
  try {
    const { supabase } = await import('@/integrations/supabase/client');
    const { data } = await supabase
      .from('app_settings' as any)
      .select('key,value')
      .in('key', ['discount_min_items', 'discount_percentage']);

    if (Array.isArray(data)) {
      const minRow = data.find((r: any) => r.key === 'discount_min_items');
      const pctRow = data.find((r: any) => r.key === 'discount_percentage');
      if (minRow?.value) discountMinItems = Number(minRow.value);
      if (pctRow?.value)  discountPercentage = Number(pctRow.value) / 100;
    }
    discountSettingsLoaded = true;
  } catch {
    // keep defaults on error
  }
}

// Load discount settings immediately on module init
loadDiscountSettings();

function notify() {
  listeners.forEach(l => l());
}

subscribeCartStorage((items: CartItem[]) => {
  cartItems = items;
  notify();
});

export function getCartItems() { return cartItems; }

function persistCart() {
  saveCartItemsToStorage(cartItems);
}

export function addToCart(product: CartProduct) {
  if (!product?.id) return;
  // Renovaciones SÍ deduplican por subscription_id (no tiene sentido duplicarlas).
  // Las compras nuevas pueden tener la misma identificación de producto pero
  // una duración distinta, por lo que solo se agrupan si duración y clave coinciden.
  if (product.renewal && product.subscription_id) {
    const existing = cartItems.find(i => i.product.subscription_id === product.subscription_id);
    if (existing) {
      notify();
      return;
    }
    cartItems = [...cartItems, { product, quantity: 1 }];
    persistCart();
    notify();
    return;
  }

  const existing = cartItems.find(i =>
    i.product.id === product.id &&
    i.product.duration_days === product.duration_days &&
    (product.cart_key ? i.product.cart_key === product.cart_key : true) &&
    !i.product.renewal
  );

  if (existing) {
    cartItems = cartItems.map(i =>
      i.product.id === product.id &&
      i.product.duration_days === product.duration_days &&
      (product.cart_key ? i.product.cart_key === product.cart_key : true) &&
      !i.product.renewal
        ? { ...i, quantity: i.quantity + 1 }
        : i
    );
  } else {
    cartItems = [...cartItems, { product, quantity: 1 }];
  }

  persistCart();
  notify();
}

export function removeFromCart(key: string) {
  cartItems = cartItems.filter(i => i.product.cart_key !== key && i.product.id !== key);
  persistCart();
  notify();
}

export function clearCart() {
  cartItems = [];
  persistCart();
  notify();
}

export function getCartSubtotal() {
  return cartItems.reduce((sum, i) => sum + i.product.price * i.quantity, 0);
}

export function getCartDiscount() {
  const subtotal = getCartSubtotal();
  const totalItems = getCartCount();
  return totalItems >= discountMinItems ? subtotal * discountPercentage : 0;
}

export function refreshDiscountSettings() {
  discountSettingsLoaded = false;
  loadDiscountSettings().then(() => notify());
}

export function getCartTotal() {
  return getCartSubtotal() - getCartDiscount();
}

export function getCartCount() {
  return cartItems.reduce((sum, i) => sum + i.quantity, 0);
}

export function subscribeCart(listener: () => void) {
  listeners.push(listener);
  return () => { listeners = listeners.filter(l => l !== listener); };
}
