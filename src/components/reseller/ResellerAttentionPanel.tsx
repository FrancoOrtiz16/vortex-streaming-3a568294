import { AlertTriangle, Loader2, MessageCircle, RefreshCw } from 'lucide-react';
import {
  daysLeftFor,
  formatMoney,
  getServiceAccent,
  isPendingStatus,
  type ResellerSubscription,
} from './resellerUtils';

interface ResellerAttentionPanelProps {
  items: ResellerSubscription[];
  renewingId: string | null;
  onRenew: (sub: ResellerSubscription) => void;
  onContact: (sub: ResellerSubscription) => void;
  /** Costo de renovar (tu precio de reseller); se muestra junto al botón en pantallas anchas. */
  costOf?: (sub: ResellerSubscription) => number | null;
}

function dueText(days: number | null) {
  if (days === null) return 'sin fecha';
  if (days < 0) return `venció hace ${Math.abs(days)} d`;
  if (days === 0) return 'vence hoy';
  if (days === 1) return 'vence mañana';
  return `vence en ${days} días`;
}

/**
 * "Requieren tu atención": vencimientos cercanos y pagos sin confirmar, en
 * filas compactas con la acción principal a la derecha.
 */
export function ResellerAttentionPanel({ items, renewingId, onRenew, onContact, costOf }: ResellerAttentionPanelProps) {
  if (items.length === 0) return null;

  return (
    <section className="rounded-[18px] border border-[#f5b041]/30 bg-[#f5b041]/[0.05] px-4 py-3">
      <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-[#f5b041]">
        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        Requieren tu atención
        <span className="rounded-full bg-[#f5b041]/15 px-2 py-px font-sans text-[11px]">{items.length}</span>
      </h2>
      <div className="mt-1 grid md:grid-cols-2 md:gap-x-6">
        {items.map((sub) => {
          const accent = getServiceAccent(sub.service_name);
          const pending = isPendingStatus(sub.status);
          const renewing = renewingId === sub.id;
          const cost = costOf ? costOf(sub) : null;

          return (
            <div key={sub.id} className="flex items-center gap-2.5 border-t border-[#f5b041]/15 py-2.5 first:border-t-0 md:[&:nth-child(2)]:border-t-0">
              <span
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] text-xs font-bold"
                style={{ backgroundColor: `${accent}22`, color: accent, boxShadow: `inset 0 0 0 1px ${accent}55` }}
                aria-hidden="true"
              >
                {(sub.service_name || '?').charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-white">{sub.service_name}</p>
                <p className="truncate text-xs text-[#98a1b3]">
                  {sub.profile_name || 'Sin nombre'}
                  {' · '}
                  <span className={`font-semibold ${pending ? 'text-[#5aaeff]' : 'text-[#f5b041]'}`}>
                    {pending ? 'pago pendiente' : dueText(daysLeftFor(sub))}
                  </span>
                </p>
              </div>
              {pending ? (
                <button
                  type="button"
                  onClick={() => onContact(sub)}
                  className="inline-flex h-[34px] flex-shrink-0 items-center gap-1.5 rounded-[10px] border border-[#283042] bg-white/[0.03] px-3 text-[12.5px] font-semibold text-white transition hover:bg-white/[0.07]"
                >
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Contactar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onRenew(sub)}
                  disabled={renewing}
                  title="Añade la renovación a tu carrito"
                  className="inline-flex h-[34px] flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[#2563eb] px-3 text-[12.5px] font-semibold text-white transition hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {renewing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Renovar
                  {cost !== null && <span className="hidden sm:inline"> · {formatMoney(cost)}</span>}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
