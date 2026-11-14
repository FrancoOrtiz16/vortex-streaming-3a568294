import { Gift } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DIALOG_CONTENT_CLASS, DIALOG_OVERLAY_CLASS } from '@/components/ui/dialog';

interface OwnerCreditOfferModalProps {
  open: boolean;
  percentage: number;
  effectivePercentage: number;
  hasBenefit: boolean;
  onApply: () => void;
  onDefer: () => void;
}

const BTN_BASE =
  'inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-[12px] px-4 text-[14px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff] sm:flex-1';
const BTN_PRIMARY = `${BTN_BASE} bg-[#2563eb] text-white hover:bg-[#1d4ed8]`;
const BTN_SECONDARY = `${BTN_BASE} border border-[#283042] bg-white/[0.03] text-white hover:bg-white/[0.07]`;

/**
 * Apenas el cliente abre el carrito y tiene crédito acumulado por su código
 * (gente que canjeó su código de referido) sin decisión tomada todavía, le
 * pregunta si lo quiere usar en esta compra o dejarlo guardado para otra.
 * Antes el crédito se aplicaba solo y en silencio (ni el cliente lo elegía
 * ni se veía en el carrito, solo dentro del checkout) — ver
 * cartStore.ts (ownerCreditPercentage/ownerCreditDecision).
 *
 * No usa el Dialog de Radix a propósito: no tiene botón de cerrar ni se
 * cierra tocando afuera (hay que elegir una opción). Copia el mismo marco
 * visual (hoja inferior en celular, ventana centrada en computadora).
 */
export function OwnerCreditOfferModal({ open, percentage, effectivePercentage, hasBenefit, onApply, onDefer }: OwnerCreditOfferModalProps) {
  if (!open) return null;

  const pct = Math.round(percentage);

  return (
    <>
      <div className={cn(DIALOG_OVERLAY_CLASS, 'animate-in fade-in-0')} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="owner-credit-offer-title"
        aria-describedby="owner-credit-offer-desc"
        className={cn(
          DIALOG_CONTENT_CLASS,
          'animate-in fade-in-0 slide-in-from-bottom sm:max-w-md sm:slide-in-from-bottom-4 sm:zoom-in-[0.97]',
        )}
      >
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
            <Gift className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 id="owner-credit-offer-title" className="font-display text-[19px] font-bold leading-tight tracking-tight text-white">
              Tienes un <span className="text-[#5aaeff]">{pct}% de descuento</span> acumulado
            </h2>
            <p id="owner-credit-offer-desc" className="text-[13.5px] leading-relaxed text-[#98a1b3]">
              {hasBenefit
                ? `Lo ganaste porque otras personas usaron tu código promocional. En este carrito equivale a ${effectivePercentage}% de descuento. ¿Quieres usarlo ahora o guardarlo para otra compra?`
                : 'Lo ganaste porque otras personas usaron tu código promocional, pero no aplica a renovaciones ni recargas gaming: en este carrito no cambiaría tu total. Puedes dejarlo guardado para tu próxima compra.'}
            </p>
          </div>
        </div>

        <div className="mt-1 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onDefer}
            className={hasBenefit ? BTN_SECONDARY : BTN_PRIMARY}
          >
            {hasBenefit ? 'Dejarlo para después' : 'Entendido'}
          </button>
          {hasBenefit && (
            <button
              type="button"
              onClick={onApply}
              className={BTN_PRIMARY}
            >
              Aplicarlo ahora
            </button>
          )}
        </div>
      </div>
    </>
  );
}
