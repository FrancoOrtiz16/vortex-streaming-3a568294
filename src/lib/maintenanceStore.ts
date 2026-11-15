import { useSyncExternalStore } from 'react';

/**
 * Estado del modo mantenimiento compartido por toda la app (lo actualiza
 * useMaintenanceMode). En mantenimiento la tienda sigue abierta, pero los
 * clientes solo pueden RENOVAR: el carrito no acepta compras nuevas
 * (cartStore.addToCart), el pago las rechaza (submitOrder) y la base las
 * bloquea (block_new_purchases_in_maintenance, ver
 * supabase/migrations/20261115000000_maintenance_renewals_only.sql).
 */
let active = false;
const listeners = new Set<() => void>();

export const MAINTENANCE_RENEWALS_ONLY_MESSAGE =
  'Estamos en mantenimiento: por ahora solo puedes renovar tus servicios. Las compras nuevas vuelven pronto.';

export function setMaintenanceActive(value: boolean) {
  if (active === value) return;
  active = value;
  listeners.forEach((listener) => listener());
}

export function isMaintenanceActive() {
  return active;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMaintenanceActive() {
  return useSyncExternalStore(subscribe, isMaintenanceActive, isMaintenanceActive);
}
