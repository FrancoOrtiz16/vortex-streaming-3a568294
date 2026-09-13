import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { User } from '@supabase/supabase-js';
import { getEffectiveDiscountPercentage, type PromoOverride } from '@/store/cartStore';
import { previewPromoCode, getOwnerPendingDiscount, PROMO_REASON_MESSAGES } from '@/lib/promoCodes';

export interface AppliedPromo {
  code: string;
  codeId: string;
  discountPercentage: number;
}

interface UsePromoCodeParams {
  open: boolean;
  user: User | null;
  isReseller: boolean;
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
 * Encapsula el código promocional y el crédito acumulado del dueño de un
 * código: ambos son mutuamente excluyentes con el descuento por cantidad
 * (ver getCartDiscount() en cartStore.ts) y exclusivos de clientes normales.
 */
export function usePromoCode({ open, user, isReseller, promoEligibleCount, streamingCount, hasBundlePromo, setPromoOverride }: UsePromoCodeParams) {
  const [ownerPendingDiscount, setOwnerPendingDiscount] = useState(0);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoChecking, setPromoChecking] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromo | null>(null);

  useEffect(() => {
    // Crédito acumulado del dueño de un código promocional: se aplica solo y
    // automático en su próxima compra, sin que tenga que escribir nada. Solo
    // aplica a clientes normales — un reseller ya compra a su propio precio.
    if (!open || !user || isReseller || hasBundlePromo) {
      setOwnerPendingDiscount(0);
      return;
    }
    let active = true;
    getOwnerPendingDiscount(user.id).then((pct) => {
      if (!active) return;
      setOwnerPendingDiscount(pct);
      if (pct > 0) setPromoOverride({ type: 'owner_credit', percentage: pct });
    });
    return () => { active = false; };
  }, [open, user, isReseller, hasBundlePromo, setPromoOverride]);

  useEffect(() => {
    // Si el cliente aceptó una promoción de complemento después de aplicar un
    // código, el código se quita: no son combinables.
    if (!hasBundlePromo) return;
    setPromoOverride(null);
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
    setPromoOverride(null);
  };

  /** Se llama al cerrar el diálogo: un código/crédito aplicado es de un solo
   * intento de checkout, no se arrastra a la próxima apertura. */
  const resetPromoState = () => {
    setPromoOverride(null);
    setPromoCodeInput('');
    setAppliedPromo(null);
    setPromoChecking(false);
  };

  return {
    ownerPendingDiscount,
    promoCodeInput,
    setPromoCodeInput,
    promoChecking,
    appliedPromo,
    handleApplyPromo,
    handleRemovePromo,
    resetPromoState,
  };
}
