import { Tag } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useCart } from '@/hooks/useCart';
import useResellerPrice from '@/hooks/useResellerPrice';
import { usePromoCode } from '@/components/shop/CheckoutDialog/usePromoCode';

/**
 * Código promocional y crédito acumulado, en la primera vista del carrito
 * (carrito lateral y /cart) en vez de dentro del checkout. Mismas reglas de
 * siempre (usePromoCode): no se combina con promociones de complemento, no
 * aplica a renovaciones, y el crédito acumulado se puede aplicar o dejar
 * para después. No se muestra a resellers (ya compran a su precio) ni sin
 * sesión (el código se valida contra la cuenta).
 */
const PromoCodeBox = () => {
  const { user } = useAuth();
  const { isReseller } = useResellerPrice();
  const {
    streamingCount,
    promoEligibleCount,
    hasBundlePromo,
    setPromoOverride,
    effectiveDiscountPercentage,
    ownerCreditPercentage,
    ownerCreditDecision,
    applyOwnerCredit,
    deferOwnerCredit,
  } = useCart();
  const {
    promoCodeInput,
    setPromoCodeInput,
    promoChecking,
    appliedPromo,
    handleApplyPromo,
    handleRemovePromo,
  } = usePromoCode({ user, promoEligibleCount, streamingCount, hasBundlePromo, setPromoOverride });

  if (!user || isReseller) return null;

  if (hasBundlePromo) {
    return (
      <p className="text-[11px] leading-4 text-[#647086]">
        Tu carrito tiene una promoción de complemento, así que no se pueden usar códigos promocionales en esta compra.
      </p>
    );
  }

  if (appliedPromo) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2">
        <p className="min-w-0 text-xs text-emerald-300">
          ✓ Código <b className="font-semibold">{appliedPromo.code}</b>: {effectiveDiscountPercentage}% de descuento
        </p>
        <button type="button" onClick={handleRemovePromo} className="shrink-0 text-[11px] text-[#98a1b3] underline hover:text-white">
          Quitar
        </button>
      </div>
    );
  }

  if (ownerCreditPercentage > 0 && ownerCreditDecision === 'applied') {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2">
        <p className="min-w-0 text-xs text-emerald-300">
          🎁 {effectiveDiscountPercentage}% de descuento acumulado aplicado
        </p>
        <button type="button" onClick={deferOwnerCredit} className="shrink-0 text-[11px] text-[#98a1b3] underline hover:text-white">
          Dejar para después
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {ownerCreditPercentage > 0 && (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-[#98a1b3]">Tienes un {Math.round(ownerCreditPercentage)}% de descuento acumulado.</span>
          <button type="button" onClick={applyOwnerCredit} className="shrink-0 font-semibold text-[#5aaeff] hover:text-white">
            Aplicar
          </button>
        </div>
      )}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void handleApplyPromo();
        }}
      >
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Código promocional</span>
          <Tag className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#647086]" />
          <input
            value={promoCodeInput}
            onChange={(e) => setPromoCodeInput(e.target.value)}
            placeholder="Código de descuento"
            autoCapitalize="characters"
            className="h-9 w-full rounded-lg border border-white/10 bg-white/[0.04] pl-8 pr-3 text-xs text-white placeholder:text-[#647086] focus:border-[#1a8cff] focus:outline-none focus:ring-1 focus:ring-[#1a8cff]/40"
          />
        </label>
        <button
          type="submit"
          disabled={!promoCodeInput.trim() || promoChecking}
          className="h-9 shrink-0 rounded-lg border border-white/10 bg-white/[0.06] px-3 text-xs font-semibold text-white transition-colors hover:bg-white/10 disabled:opacity-40"
        >
          {promoChecking ? 'Verificando…' : 'Aplicar'}
        </button>
      </form>
    </div>
  );
};

export default PromoCodeBox;
