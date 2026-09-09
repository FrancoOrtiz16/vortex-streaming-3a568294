import { useCallback, useState } from 'react';
import { reserveLastStockSlot } from '@/lib/shop/stockReservations';
import { invalidateProviderStock } from '@/hooks/useProviderStockMap';

/**
 * Punto único reusado por ProductCard.tsx y CartPage.tsx: decide si agregar
 * una unidad más excedería el stock real y, de ser así, reserva el último
 * cupo a nombre del cliente (para que se muestre sin stock para todos los
 * demás) y abre el modal de aviso en vez de agregarla al carrito.
 */
export function useLastSlotReservation() {
  const [blockedServiceName, setBlockedServiceName] = useState<string | null>(null);

  const attemptAdd = useCallback((serviceName: string, wouldExceed: boolean, proceed: () => void) => {
    if (!wouldExceed) {
      proceed();
      return;
    }

    setBlockedServiceName(serviceName);
    reserveLastStockSlot(serviceName)
      .then(() => invalidateProviderStock())
      .catch((err) => {
        console.error('[useLastSlotReservation] No se pudo reservar el último cupo:', err);
      });
  }, []);

  const closeModal = useCallback(() => setBlockedServiceName(null), []);

  return { blockedServiceName, attemptAdd, closeModal };
}
