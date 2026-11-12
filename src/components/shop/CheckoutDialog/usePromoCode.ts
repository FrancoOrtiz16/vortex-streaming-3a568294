import { useEffect, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import type { User } from '@supabase/supabase-js';
import {
  getEffectiveDiscountPercentage,
  getPromoOverride,
  getOwnerCreditDecision,
  applyOwnerCredit,
  subscribeCart,
  type PromoOverride,
} from '@/store/cartStore';
import { previewPromoCode, PROMO_REASON_MESSAGES } from '@/lib/promoCodes';

export interface AppliedPromo {
  code: string;
  codeId: string;
  discountPercentage: number;
}

/*
 * Código promocional aplicado a mano, compartido por todo el carrito: se
 * escribe en el carrito (PromoCodeBox, en el carrito lateral y en /cart) y
 * el checkout lo lee al registrar el pedido (submitOrder.ts lo audita).
 * Antes vivía en el estado local de CheckoutDialog y se borraba al cerrarlo.
 *
 * Solo cuenta como aplicado mientras cartStore.promoOverride sigue siendo
 * ESE código: si el carrito se vacía, cambia el usuario, se aplica el
 * crédito acumulado o entra una promoción de complemento, deja de valer
 * solo — así nunca queda un descuento aplicado sin su auditoría ni una
 * auditoría sin descuento.
 */
let storedPromo: AppliedPromo | null = null;
const promoListeners = new Set<() => void>();
const setStoredPromo = (value: AppliedPromo | null) => {
  storedPromo = value;
  promoListeners.forEach((listener) => listener());
};
const subscribePromo = (listener: () => void) => {
  promoListeners.add(listener);
  return () => promoListeners.delete(listener);
};

/** El código aplicado a mano, si sigue vigente en el carrito. */
export function useAppliedPromo(): AppliedPromo | null {
  const stored = useSyncExternalStore(subscribePromo, () => storedPromo);
  const override = useSyncExternalStore(subscribeCart, getPromoOverride);
  return stored && override?.type === 'code' && override.codeId === stored.codeId ? stored : null;
}

interface UsePromoCodeParams {
  user: User | null;
  /** Cuenta todo lo elegible para código/crédito (streaming nuevo + gaming/gift
   * card, ver getCartPromoEligibleCount() en cartStore.ts) — un carrito de
   * solo renovaciones da 0 acá y bloquea aplicar el código. */
  promoEligibleCount: number;
  /** Solo productos streaming nuevos: decide la franja 20%/30% del código,
   * ver getCartStreamingCount() en cartStore.ts. */
  streamingCount: number;
  /** Hay un ítem con promoción de complemento en el carrito: las promociones
   * NO se combinan con códigos promocionales ni con el crédito acumulado. */
  hasBundlePromo: boolean;
  setPromoOverride: (override: PromoOverride | null) => void;
}

/**
 * Escribir, aplicar y quitar el código promocional. El crédito acumulado del
 * dueño de un código (automático) vive en cartStore.ts y se decide desde el
 * carrito (OwnerCreditOfferModal / PromoCodeBox), no acá.
 */
export function usePromoCode({ user, promoEligibleCount, streamingCount, hasBundlePromo, setPromoOverride }: UsePromoCodeParams) {
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoChecking, setPromoChecking] = useState(false);
  const appliedPromo = useAppliedPromo();

  useEffect(() => {
    // Si el cliente aceptó una promoción de complemento después de aplicar un
    // código a mano, el código se quita: no son combinables (el crédito
    // acumulado del dueño no necesita tocarse acá — getCartDiscount() ya lo
    // ignora mientras haya una promoción de complemento activa).
    if (!hasBundlePromo) return;
    if (getPromoOverride()?.type === 'code') setPromoOverride(null);
    setStoredPromo(null);
    setPromoCodeInput('');
  }, [hasBundlePromo, setPromoOverride]);

  const handleApplyPromo = async () => {
    const code = promoCodeInput.trim();
    if (!code || !user) return;
    if (hasBundlePromo) {
      toast.error('Los códigos promocionales no se combinan con una promoción de complemento. Quita el producto en promoción para usar tu código.');
      return;
    }
    // Los códigos promocionales son solo para compras nuevas, nunca para
    // renovaciones (promoEligibleCount ya las excluye, ver
    // getCartPromoEligibleCount() en cartStore.ts — a diferencia de
    // streamingCount, esta sí cuenta gaming/gift cards, que también reciben
    // descuento vía getCartDiscount()). Sin esto, un carrito de solo
    // renovaciones igual canjearía el código (gastando el único uso que
    // tiene ese cliente) sin que el descuento termine aplicándose a nada.
    if (promoEligibleCount <= 0) {
      toast.error('Los códigos promocionales no aplican a renovaciones. Agrega un servicio nuevo al carrito para poder usarlo.');
      return;
    }
    setPromoChecking(true);
    try {
      // La franja 20%/30% del código se decide por cantidad de productos
      // streaming, no por el total del carrito — un gaming/gift card sumado
      // al lado no debe subir a nadie de franja (igual queda topado aparte).
      const result = await previewPromoCode(code, user.id, streamingCount);
      if ('error' in result) {
        toast.error(result.error);
        return;
      }
      if (!result.valid || !result.promoCodeId || result.discountPercentage === null) {
        toast.error(PROMO_REASON_MESSAGES[result.reason ?? ''] || 'Código inválido');
        return;
      }
      setStoredPromo({ code, codeId: result.promoCodeId, discountPercentage: result.discountPercentage });
      setPromoOverride({ type: 'code', codeId: result.promoCodeId });
      setPromoCodeInput('');
      // % real ya aplicado (no el nominal del código): en carritos con gaming
      // o gift cards difieren porque esa parte queda topada, y prometerle acá
      // el % crudo del código es justo lo que generaba la confusión.
      toast.success(`Código aplicado: ${getEffectiveDiscountPercentage()}% de descuento`);
    } finally {
      setPromoChecking(false);
    }
  };

  const handleRemovePromo = () => {
    setStoredPromo(null);
    setPromoCodeInput('');
    // Un código a mano reemplazó el crédito acumulado al aplicarse (ver
    // handleApplyPromo); al quitarlo, si el cliente ya había elegido
    // aplicar su crédito (desde el modal del carrito) vuelve solo, en vez
    // de dejar el carrito sin ningún descuento.
    if (getOwnerCreditDecision() === 'applied') {
      applyOwnerCredit();
    } else {
      setPromoOverride(null);
    }
  };

  return {
    promoCodeInput,
    setPromoCodeInput,
    promoChecking,
    appliedPromo,
    handleApplyPromo,
    handleRemovePromo,
  };
}
