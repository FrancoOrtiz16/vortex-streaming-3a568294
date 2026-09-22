import { Gift } from 'lucide-react';

interface OwnerCreditOfferModalProps {
  open: boolean;
  percentage: number;
  effectivePercentage: number;
  hasBenefit: boolean;
  onApply: () => void;
  onDefer: () => void;
}

/**
 * Apenas el cliente abre el carrito y tiene crédito acumulado por su código
 * (gente que canjeó su código de referido) sin decisión tomada todavía, le
 * pregunta si lo quiere usar en esta compra o dejarlo guardado para otra.
 * Antes el crédito se aplicaba solo y en silencio (ni el cliente lo elegía
 * ni se veía en el carrito, solo dentro del checkout) — ver
 * cartStore.ts (ownerCreditPercentage/ownerCreditDecision).
 */
export function OwnerCreditOfferModal({ open, percentage, effectivePercentage, hasBenefit, onApply, onDefer }: OwnerCreditOfferModalProps) {
  if (!open) return null;

  const pct = Math.round(percentage);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4">
      <div className="max-w-md w-full glass neon-border rounded-2xl p-6 sm:p-7 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-neon/10 border border-neon/30">
          <Gift className="w-5 h-5 text-neon" />
        </div>
        <h3 className="font-display text-lg font-bold mb-2">
          Tienes un <span className="neon-text">{pct}% de descuento</span> acumulado
        </h3>
        <p className="text-sm text-muted-foreground mb-5">
          {hasBenefit
            ? `Ganaste este crédito porque otras personas usaron tu código promocional. Aplicado a este carrito equivale a ${effectivePercentage}% de descuento. ¿Quieres usarlo en esta compra o prefieres guardarlo para otra?`
            : 'Ganaste este crédito porque otras personas usaron tu código promocional, pero no aplica a renovaciones ni recargas gaming — en este carrito no cambiaría tu total. Podés dejarlo guardado para tu próxima compra.'}
        </p>
        <div className="flex gap-3 justify-center">
          {hasBenefit && (
            <button
              onClick={onApply}
              className="px-5 py-2.5 rounded-xl bg-neon text-white font-semibold shadow-[var(--glow-neon-border)] hover:brightness-110 transition"
            >
              Aplicarlo ahora
            </button>
          )}
          <button
            onClick={onDefer}
            className="px-5 py-2.5 rounded-xl bg-secondary text-secondary-foreground hover:bg-secondary/70 transition"
          >
            {hasBenefit ? 'Dejarlo para después' : 'Entendido'}
          </button>
        </div>
      </div>
    </div>
  );
}
