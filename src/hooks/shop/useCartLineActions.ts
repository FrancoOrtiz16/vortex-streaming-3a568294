import { useCallback } from 'react';
import { useCart } from '@/hooks/useCart';
import { useStockClaim } from '@/hooks/shop/useStockClaim';
import { releaseOneStockUnit } from '@/lib/shop/stockReservations';
import { formatDurationLabel } from '@/lib/durationVariants';
import type { CartProduct } from '@/store/cartStore';

const PLAN_ADJECTIVES: Record<number, string> = {
  15: 'quincenal',
  30: 'mensual',
  90: 'trimestral',
  180: 'semestral',
  365: 'anual',
};

/** Etiqueta del plan de una línea del carrito ("Combo mensual", "1 mes"...). */
export const getPlanBadge = (category: string, durationDays: number) => {
  const isCombo = category?.toLowerCase() === 'combos';
  if (isCombo) {
    const adjective = PLAN_ADJECTIVES[durationDays] ?? formatDurationLabel(durationDays).toLowerCase();
    return `Combo ${adjective}`;
  }
  return formatDurationLabel(durationDays).toLowerCase();
};

interface CartLine {
  product: CartProduct;
  quantity: number;
}

/**
 * Sumar y restar unidades de una línea del carrito. Punto único usado por la
 * página del carrito (CartPage) y el carrito lateral (CartDrawer), para que
 * los dos reserven y liberen stock exactamente igual.
 */
export function useCartLineActions() {
  const { setQuantity } = useCart();
  const { blocked, claimAndAdd, closeModal } = useStockClaim();

  const decrement = useCallback((item: CartLine) => {
    const key = item.product.cart_key || item.product.id;
    const isCombo = (item.product.category as string) === 'Combos';
    const isGaming = item.product.product_type === 'gaming_topup';
    // Best-effort: libera 1 unidad de la reserva de este servicio (no
    // bloquea la UI si falla, se limpiaría sola por TTL).
    if (!isCombo && !isGaming) {
      void releaseOneStockUnit(item.product.name);
    }
    setQuantity(key, item.quantity - 1);
  }, [setQuantity]);

  const increment = useCallback((item: CartLine) => {
    const key = item.product.cart_key || item.product.id;
    const isCombo = (item.product.category as string) === 'Combos';
    const isGaming = item.product.product_type === 'gaming_topup';
    const proceed = () => setQuantity(key, item.quantity + 1);
    // Los combos dependen del stock de sus servicios individuales (no de
    // get_public_stock directamente) y gaming no maneja stock de perfiles —
    // solo se reclama acá para servicios individuales.
    if (isCombo || isGaming) {
      proceed();
      return;
    }
    void claimAndAdd(item.product.name, item.quantity, proceed);
  }, [claimAndAdd, setQuantity]);

  return { decrement, increment, blocked, closeModal };
}
