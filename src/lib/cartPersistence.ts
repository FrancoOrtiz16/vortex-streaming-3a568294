const BROADCAST_CHANNEL_NAME = 'vortex_cart_channel';
const CART_EXPIRATION_MS = 24 * 60 * 60 * 1000; // 24 horas
// Cada producto agregado al carrito vive 30 minutos; pasado ese tiempo se
// quita solo del carrito del cliente. El snapshot del admin ("Carritos sin
// completar") NO se vacía por esto — ver persistCart en cartStore.ts.
export const CART_ITEM_EXPIRATION_MS = 30 * 60 * 1000;

/** Un item expira por su propio `addedAt`; los items viejos sin `addedAt`
 * usan el `savedAt` del payload como referencia. */
export function isCartItemExpired(item: unknown, fallbackSavedAt?: number): boolean {
  const addedAt =
    item && typeof item === 'object' && typeof (item as { addedAt?: unknown }).addedAt === 'number'
      ? (item as { addedAt: number }).addedAt
      : fallbackSavedAt;
  if (typeof addedAt !== 'number') return false;
  return Date.now() - addedAt > CART_ITEM_EXPIRATION_MS;
}

function getCartStorageKey(userId: string | null): string {
  return userId ? `vortex_cart_items_v1_${userId}` : 'vortex_cart_items_v1_guest';
}

const GUEST_CART_ID_KEY = 'vortex_guest_cart_id';

/** Identificador anónimo de este navegador para el carrito de un visitante
 * sin cuenta (cart_snapshots.guest_id). Se crea la primera vez que hace
 * falta; null si no hay localStorage (modo privado estricto). */
export function getOrCreateGuestCartId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    let id = window.localStorage.getItem(GUEST_CART_ID_KEY);
    if (!id) {
      id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
        });
      window.localStorage.setItem(GUEST_CART_ID_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** Id de visitante ya existente (sin crear uno nuevo). */
export function getExistingGuestCartId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(GUEST_CART_ID_KEY);
  } catch {
    return null;
  }
}

/** Vacía el carrito de visitante guardado en este navegador. */
export function clearGuestCartStorage() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getCartStorageKey(null));
  } catch {
    // sin localStorage no hay nada que limpiar
  }
}

export function loadCartItemsFromStorage(userId: string | null) {
  if (typeof window === 'undefined') return [];
  const storageKey = getCartStorageKey(userId);

  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);

    if (Array.isArray(parsed)) {
      return parsed.filter(item => !isCartItemExpired(item));
    }

    if (!parsed || !Array.isArray(parsed.items) || typeof parsed.savedAt !== 'number') {
      return [];
    }

    const isExpired = Date.now() - parsed.savedAt > CART_EXPIRATION_MS;
    if (isExpired) {
      window.localStorage.removeItem(storageKey);
      return [];
    }

    return parsed.items.filter(item => !isCartItemExpired(item, parsed.savedAt));
  } catch (error) {
    console.warn('[cartPersistence] Error parsing cart from storage', error);
    return [];
  }
}

export function saveCartItemsToStorage(items: unknown[], userId: string | null) {
  if (typeof window === 'undefined') return;
  try {
    const storageKey = getCartStorageKey(userId);
    const payload = { items, savedAt: Date.now() };
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.postMessage({ type: 'CART_UPDATED', payload: items, userId });
      channel.close();
    }
  } catch (error) {
    console.warn('[cartPersistence] Error saving cart to storage', error);
  }
}

export function subscribeCartStorage(listener: (items: unknown[]) => void, userId: string | null) {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const storageKey = getCartStorageKey(userId);

  const handleStorageEvent = (event: StorageEvent) => {
    if (event.key !== storageKey) return;
    if (!event.newValue) {
      listener([]);
      return;
    }

    try {
      const parsed = JSON.parse(event.newValue);
      const items = Array.isArray(parsed) ? parsed : (parsed?.items ?? []);
      listener(Array.isArray(items) ? items : []);
    } catch (error) {
      console.warn('[cartPersistence] Error parsing storage event payload', error);
    }
  };

  const handleBroadcast = (event: MessageEvent) => {
    if (!event.data || event.data.type !== 'CART_UPDATED') return;
    if (event.data.userId !== userId) return;
    listener(Array.isArray(event.data.payload) ? event.data.payload : []);
  };

  window.addEventListener('storage', handleStorageEvent);

  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(BROADCAST_CHANNEL_NAME) : null;
  if (channel) {
    channel.addEventListener('message', handleBroadcast);
  }

  return () => {
    window.removeEventListener('storage', handleStorageEvent);
    if (channel) {
      channel.removeEventListener('message', handleBroadcast);
      channel.close();
    }
  };
}

// El mismo cliente puede tener el checkout abierto en dos pestañas a la
// vez (el carrito ya se sincroniza entre ellas vía localStorage/
// BroadcastChannel arriba) — sin esto, confirmar el pago casi al mismo
// tiempo en ambas puede crear dos compras del mismo carrito, porque cada
// pestaña es un proceso de React independiente y el guard `isSubmittingRef`
// del diálogo solo protege contra un doble click DENTRO de la misma
// pestaña. `localStorage` sí es compartido entre pestañas del mismo
// origen, así que sirve como mutex real entre procesos.
const CHECKOUT_LOCK_TTL_MS = 60_000;

function getCheckoutLockKey(userId: string): string {
  return `vortex_checkout_lock_v1_${userId}`;
}

/** Intenta tomar el lock; devuelve false si otra pestaña ya lo tiene
 * tomado y todavía no expiró (checkout en curso ahí). */
export function acquireCheckoutLock(userId: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const key = getCheckoutLockKey(userId);
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const lockedAt = Number(raw);
      if (!Number.isNaN(lockedAt) && Date.now() - lockedAt < CHECKOUT_LOCK_TTL_MS) {
        return false;
      }
    }
    window.localStorage.setItem(key, String(Date.now()));
    return true;
  } catch {
    // Si localStorage falla (modo privado, cuota llena), no bloquear la
    // compra por esto — el guard de la misma pestaña sigue protegiendo.
    return true;
  }
}

export function releaseCheckoutLock(userId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getCheckoutLockKey(userId));
  } catch {
    // no-op
  }
}
