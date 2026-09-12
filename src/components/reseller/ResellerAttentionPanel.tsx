import { AlertTriangle, Loader2, MessageCircle, RefreshCw } from 'lucide-react';
import {
  daysLabel,
  daysLeftFor,
  getServiceAccent,
  isPendingStatus,
  type ResellerSubscription,
} from './resellerUtils';

interface ResellerAttentionPanelProps {
  items: ResellerSubscription[];
  renewingId: string | null;
  onRenew: (sub: ResellerSubscription) => void;
  onContact: (sub: ResellerSubscription) => void;
}

/**
 * Bloque "Requieren tu atención": vencimientos cercanos y pagos sin confirmar,
 * en una rejilla de dos columnas con la acción principal a la derecha.
 */
export function ResellerAttentionPanel({ items, renewingId, onRenew, onContact }: ResellerAttentionPanelProps) {
  if (items.length === 0) return null;

  return (
    <section className="rounded-3xl border border-[#F59E0B]/25 bg-[linear-gradient(135deg,rgba(51,36,17,0.55),rgba(11,13,20,0.9))] p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2 sm:mb-4">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-[#F59E0B]/15 text-[#FBBF24]">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        </span>
        <h2 className="text-sm font-semibold text-white sm:text-base">Requieren tu atención</h2>
        <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
          {items.length}
        </span>
      </div>

      <div className="grid gap-2 sm:gap-3 md:grid-cols-2">
        {items.map((sub) => {
          const accent = getServiceAccent(sub.service_name);
          const days = daysLeftFor(sub);
          const pending = isPendingStatus(sub.status);
          const renewing = renewingId === sub.id;

          return (
            <div
              key={sub.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white"
                  style={{ backgroundColor: `${accent}26`, color: accent, boxShadow: `inset 0 0 0 1px ${accent}40` }}
                  aria-hidden="true"
                >
                  {(sub.service_name || '?').charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-white sm:text-sm">{sub.service_name}</p>
                  <p className="truncate text-[11px] text-slate-400">
                    <span className="text-slate-300">{sub.profile_name || 'Sin nombre'}</span>
                    {' · '}
                    <span className={pending ? 'text-[#60A5FA]' : 'text-[#FBBF24]'}>
                      {pending ? 'Pago pendiente' : daysLabel(days)}
                    </span>
                  </p>
                </div>
              </div>

              {pending ? (
                <button
                  type="button"
                  onClick={() => onContact(sub)}
                  className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-white/10"
                >
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Contactar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onRenew(sub)}
                  disabled={renewing}
                  className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#3B82F6,#1a5fd6)] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                >
                  {renewing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Añadir al carrito
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
