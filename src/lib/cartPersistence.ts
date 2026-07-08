const BROADCAST_CHANNEL_NAME = 'vortex_cart_channel';
const CART_EXPIRATION_MS = 24 * 60 * 60 * 1000; // 24 horas

function getCartStorageKey(userId: string | null): string {
  return userId ? `vortex_cart_items_v1_${userId}` : 'vortex_cart_items_v1_guest';
}

export function loadCartItemsFromStorage(userId: string | null) {
  if (typeof window === 'undefined') return [];
  const storageKey = getCartStorageKey(userId);

  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);

    if (Array.isArray(parsed)) {
      return parsed;
    }

    if (!parsed || !Array.isArray(parsed.items) || typeof parsed.savedAt !== 'number') {
      return [];
    }

    const isExpired = Date.now() - parsed.savedAt > CART_EXPIRATION_MS;
    if (isExpired) {
      window.localStorage.removeItem(storageKey);
      return [];
    }

    return parsed.items;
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
