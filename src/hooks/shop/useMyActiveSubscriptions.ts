import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import {
  getActiveSubscriptionsSnapshot,
  subscribeToActiveSubscriptions,
  type ActiveSubscriptionRow,
} from '@/lib/shop/activeSubscriptionsStore';

/**
 * Suscripciones del usuario logueado, leídas del store compartido (ver
 * activeSubscriptionsStore.ts) — para no repetir la misma consulta en cada
 * componente que necesita saber "¿el cliente ya tiene esto activo?".
 */
export function useMyActiveSubscriptions(): ActiveSubscriptionRow[] {
  const { user } = useAuth();
  const [rows, setRows] = useState<ActiveSubscriptionRow[]>([]);

  const applySnapshot = useCallback(() => {
    setRows(getActiveSubscriptionsSnapshot() ?? []);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToActiveSubscriptions(user?.id ?? null, applySnapshot);
    applySnapshot();
    return unsubscribe;
  }, [user?.id, applySnapshot]);

  return rows;
}
