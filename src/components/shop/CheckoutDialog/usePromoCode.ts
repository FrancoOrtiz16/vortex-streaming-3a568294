import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { User } from '@supabase/supabase-js';
import {
  getEffectiveDiscountPercentage,
  getPromoOverride,
  getOwnerCreditDecision,
  applyOwnerCredit,
  type PromoOverride,
} from '@/store/cartStore';
import { previewPromoCode, PROMO_REASON_MESSAGES } from '@/lib/promoCodes';

export interface AppliedPromo {
  code: string;
  codeId: string;
  discountPercentage: number;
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
 * Encapsula SOLO el código promocional aplicado a mano. El crédito
 * acumulado del dueño de un código (automático, no requiere que el cliente
 * escriba nada) vive en cartStore.ts — se carga apenas se conoce al usuario
 * y el cliente decide aplicarlo o dejarlo para después desde el modal del
 * carrito (ver OwnerCreditOfferModal en CartPage.tsx), no acá. Antes ese
 * crédito se cargaba y aplicaba DENTRO de este hook, gateado por si el
 * diálogo de checkout estaba abierto — por eso nunca se veía en /cart.
 */
export function usePromoCode({ user, promoEligibleCount, streamingCount, hasBundlePromo, setPromoOverride }: UsePromoCodeParams) {
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoChecking, setPromoChecking] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromo | null>(null);

  useEffect(() => {
    // Si el cliente aceptó una promoción de complemento después de aplicar un
    // código a mano, el código se quita: no son combinables (el crédito
    // acumulado del dueño no necesita tocarse acá — getCartDiscount() ya lo
    // ignora mientras haya una promoción de complemento activa).
    if (!hasBundlePromo) return;
    if (getPromoOverride()?.type === 'code') setPromoOverride(null);
    setAppliedPromo(null);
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
      setAppliedPromo({ code, codeId: result.promoCodeId, discountPercentage: result.discountPercentage });
      setPromoOverride({ type: 'code', codeId: result.promoCodeId });
      // % real ya aplicado (no el nominal del código): en carritos con gaming
      // o gift cards difieren porque esa parte queda topada, y prometerle acá
      // el % crudo del código es justo lo que generaba la confusión.
      toast.success(`Código aplicado: ${getEffectiveDiscountPercentage()}% de descuento`);
    } finally {
      setPromoChecking(false);
    }
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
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

  /** Se llama al cerrar el diálogo: un código aplicado A MANO es de un solo
   * intento de checkout, no se arrastra a la próxima apertura. El crédito
   * acumulado del dueño y su decisión (aplicar/dejar para después) NO se
   * tocan acá — viven en cartStore.ts, no en esta sesión de checkout. */
  const resetPromoState = () => {
    if (getPromoOverride()?.type === 'code') {
      if (getOwnerCreditDecision() === 'applied') {
        applyOwnerCredit();
      } else {
        setPromoOverride(null);
      }
    }
    setPromoCodeInput('');
    setAppliedPromo(null);
    setPromoChecking(false);
  };

  return {
    promoCodeInput,
    setPromoCodeInput,
    promoChecking,
    appliedPromo,
    handleApplyPromo,
    handleRemovePromo,
    resetPromoState,
  };
}
