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
  /** Recargas gaming: producto sin duración/vigencia, entregado a un Player ID externo. */
  product_type?: 'streaming' | 'gaming_topup';
  gaming_product_id?: string;
  player_id?: string;
  server_id?: string;
  email?: string;
}

import { loadCartItemsFromStorage, saveCartItemsToStorage, subscribeCartStorage } from '@/lib/cartPersistence';
import { supabase } from '@/integrations/supabase/client';
import { trackEvent } from '@/lib/analytics';

export interface CartItem {
  product: CartProduct;
  quantity: number;
}

let listeners: (() => void)[] = [];
let cartItems: CartItem[] = [];
let currentUserId: string | null = null;
let currentUserIsAdmin = false;
let unsubscribeStorage: (() => void) | null = null;

function notify() {
  listeners.forEach(l => l());
}

// Refleja el carrito en Supabase para poder verlo desde el admin ("carritos sin
// completar"). Solo tiene sentido para usuarios logueados (cart_snapshots.user_id
// es NOT NULL y el admin necesita saber a quién contactar).
let cartSyncTimer: ReturnType<typeof setTimeout> | null = null;
const CART_SYNC_DEBOUNCE_MS = 1500;

function syncCartSnapshotToServer() {
  if (cartSyncTimer) clearTimeout(cartSyncTimer);

  const userId = currentUserId;
  if (!userId) return;
  // El carrito de prueba de un admin no debe aparecer como "carrito abandonado" de un cliente.
  if (currentUserIsAdmin) return;

  cartSyncTimer = setTimeout(() => {
    const snapshotItems = cartItems.map(i => ({
      id: i.product.id,
      name: i.product.name,
      price: i.product.price,
      quantity: i.quantity,
      category: i.product.category,
      product_type: i.product.product_type,
    }));

    void supabase
      .from('cart_snapshots')
      .upsert(
        {
          user_id: userId,
          items: snapshotItems,
          subtotal: getCartSubtotal(),
        },
        { onConflict: 'user_id' },
      )
      .then(({ error }) => {
        if (error) console.warn('[cartStore] Error sincronizando carrito con el servidor:', error);
      });
  }, CART_SYNC_DEBOUNCE_MS);
}

export function initCartForUser(userId: string | null, isAdmin = false) {
  currentUserId = userId;
  currentUserIsAdmin = isAdmin;

  // Limpiar suscripción anterior si existe
  if (unsubscribeStorage) {
    unsubscribeStorage();
  }
  
  // Cargar carrito del nuevo usuario
  cartItems = loadCartItemsFromStorage(userId);
  
  // Suscribirse a cambios de storage para el nuevo usuario
  unsubscribeStorage = subscribeCartStorage((items: CartItem[]) => {
    cartItems = items;
    notify();
  }, userId);
  
  notify();
}

export function getCartItems() { return cartItems; }

function persistCart() {
  saveCartItemsToStorage(cartItems, currentUserId);
  syncCartSnapshotToServer();
}

export function addToCart(product: CartProduct) {
  if (!product?.id) return;

  if (!currentUserIsAdmin) {
    trackEvent('add_to_cart', typeof window !== 'undefined' ? window.location.pathname : '/', currentUserId, {
      product_id: product.id,
      product_name: product.name,
      price: product.price,
    });
  }

  // Renovaciones SÍ deduplican por subscription_id (no tiene sentido duplicarlas).
  // Las compras nuevas pueden tener la misma identificación de producto pero
  // una duración distinta, por lo que solo se agrupan si duración y clave coinciden.
  if (product.renewal && product.subscription_id) {
    const existingIndex = cartItems.findIndex(
      i => i.product.subscription_id === product.subscription_id
    );

    if (existingIndex !== -1) {
      // Ya estaba en el carrito: refrescar con los datos actuales del producto (precio, fecha de expiración, nota de renovación) en vez de dejar los datos viejos con los que se agregó la primera vez.
      cartItems = cartItems.map((item, index) =>
        index === existingIndex ? { product, quantity: 1 } : item
      );
      persistCart();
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
  if (!currentUserIsAdmin) {
    trackEvent('remove_from_cart', typeof window !== 'undefined' ? window.location.pathname : '/', currentUserId, {
      key,
    });
  }
  persistCart();
  notify();
}

export function setCartItemQuantity(key: string, quantity: number) {
  if (quantity < 1) return;
  cartItems = cartItems.map(i =>
    (i.product.cart_key === key || i.product.id === key) ? { ...i, quantity } : i
  );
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
  return totalItems >= 2 ? subtotal * 0.1 : 0;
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
