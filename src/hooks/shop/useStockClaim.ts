import { useCallback, useState } from 'react';
import { claimStockUnit } from '@/lib/shop/stockReservations';
import { invalidateProviderStock } from '@/hooks/useProviderStockMap';

interface BlockedStock {
  serviceName: string;
  /** Si el cliente ya tenía otra unidad de este servicio en el carrito
   * (esa sigue garantizada) o si esta era la primera y directamente no
   * llegó a tiempo — cambia el texto del modal, ver ImmediateStockLimitModal. */
  alreadyInCart: boolean;
}

/**
 * Punto único reusado por ProductCard.tsx y CartPage.tsx: antes de agregar
 * CUALQUIER unidad (la 1ª o una adicional) de un servicio con stock de
 * perfiles, reclama atómicamente el cupo contra la base — así se cubren
 * los dos escenarios de venta de más: un mismo cliente intentando una 2ª
 * unidad cuando solo queda 1, y dos clientes DISTINTOS agarrando cada uno
 * el mismo último cupo al mismo tiempo (esto último no se puede resolver
 * comparando solo contra el stock cacheado en el frontend).
 */
export function useStockClaim() {
  const [blocked, setBlocked] = useState<BlockedStock | null>(null);

  const claimAndAdd = useCallback(async (
    serviceName: string,
    quantityAlreadyInCart: number,
    proceed: () => void,
  ): Promise<boolean> => {
    const claimed = await claimStockUnit(serviceName);
    if (!claimed) {
      invalidateProviderStock();
      setBlocked({ serviceName, alreadyInCart: quantityAlreadyInCart > 0 });
      return false;
    }
    proceed();
    return true;
  }, []);

  const closeModal = useCallback(() => setBlocked(null), []);

  return { blocked, claimAndAdd, closeModal };
}
