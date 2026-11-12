import { Check, X, PackageCheck, MessageCircle, Gift, Trash2, Eye, Loader2 } from 'lucide-react';
import type { Tables } from '@/integrations/supabase/types';
import { CredentialField } from './CredentialField';

export type GamingTopupOrder = Tables<'gaming_topup_orders'> & {
  discount_percentage?: number | null;
  promo_code_id?: string | null;
};

export const STATUS_STYLES: Record<string, string> = {
  pending_approval: 'bg-amber-400/[0.12] text-amber-300',
  processing: 'bg-blue-400/[0.12] text-blue-300',
  delivered: 'bg-emerald-400/[0.12] text-emerald-400',
  rejected: 'bg-rose-400/[0.12] text-rose-400',
};

export const STATUS_ACCENT: Record<string, string> = {
  pending_approval: '#f59e0b',
  processing: '#3b82f6',
  delivered: '#10b981',
  rejected: '#ef4444',
};

export const STATUS_LABELS: Record<string, string> = {
  pending_approval: 'Por aprobar',
  processing: 'En proceso',
  delivered: 'Entregado',
  rejected: 'Rechazado',
};

/** "hace 5 min", "hace 3 h", "hace 2 d". */
export function timeAgo(iso: string | null | undefined) {
  if (!iso) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'hace un momento';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} d`;
}

const initials = (name: string) =>
  (name || 'G').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

interface GamingOrderCardProps {
  order: GamingTopupOrder;
  /** Nombre del cliente (en la lista de trabajo los pedidos no van agrupados). */
  clientLabel?: string;
  promoCodeTextById: Record<string, string>;
  actingId: string | null;
  notifyingId: string | null;
  onApprove: (order: GamingTopupOrder) => void;
  onReject: (order: GamingTopupOrder) => void;
  onDeliver: (order: GamingTopupOrder) => void;
  onNotify: (order: GamingTopupOrder) => void;
  onOpenReceipt: (order: GamingTopupOrder) => void;
  onDelete: (order: GamingTopupOrder) => void;
}

/**
 * Un pedido gaming: juego y monto, cliente y hace cuánto, datos para
 * recargar (con copiar), precio y las acciones del estado en que está.
 * Mismas acciones que antes: aprobar/rechazar, entregar, notificar, ver
 * comprobante y eliminar.
 */
export function GamingOrderCard({
  order,
  clientLabel,
  promoCodeTextById,
  actingId,
  notifyingId,
  onApprove,
  onReject,
  onDeliver,
  onNotify,
  onOpenReceipt,
  onDelete,
}: GamingOrderCardProps) {
  const isGiftCard = order.category === 'gift_card';
  const acting = actingId === order.id;
  const total = (order.custom_price ?? order.unit_price) * order.quantity;
  const when =
    order.status === 'delivered' && order.delivered_at
      ? `entregado ${timeAgo(order.delivered_at)}`
      : order.status === 'processing'
        ? `aprobado ${timeAgo(order.updated_at)}`
        : timeAgo(order.created_at);
  const btn = 'inline-flex h-[34px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-semibold transition-colors disabled:opacity-50';

  return (
    <article className="grid gap-3 rounded-2xl border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12] p-3.5 sm:grid-cols-[1fr_auto] sm:p-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="grid h-10 w-10 shrink-0 place-items-center rounded-[11px] font-display text-xs font-bold"
            style={{ background: `${STATUS_ACCENT[order.status] ?? '#3b82f6'}26`, color: STATUS_ACCENT[order.status] ?? '#93c5fd' }}
          >
            {initials(order.product_name)}
          </span>
          <span className="font-display text-[15px] font-semibold text-white">{order.product_name}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_STYLES[order.status] ?? 'bg-white/5 text-slate-300'}`}>
            {STATUS_LABELS[order.status] ?? order.status}
          </span>
          {isGiftCard && (
            <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-500/[0.12] px-2 py-0.5 text-[10px] font-bold uppercase text-fuchsia-300">
              <Gift className="h-3 w-3" /> Gift card
            </span>
          )}
          {order.promo_code_id && (
            <span
              title={promoCodeTextById[order.promo_code_id] ? `Código: ${promoCodeTextById[order.promo_code_id]}` : undefined}
              className="rounded-full bg-fuchsia-500/[0.12] px-2 py-0.5 text-[10px] font-bold uppercase text-fuchsia-300"
            >
              🎁 {promoCodeTextById[order.promo_code_id] || 'Código promo'}
              {typeof order.discount_percentage === 'number' ? ` (${order.discount_percentage}%)` : ''}
            </span>
          )}
        </div>

        <p className="mt-1.5 text-xs text-[#98a1b3]">
          {clientLabel && <b className="font-semibold text-white">{clientLabel}</b>}
          {clientLabel && ' · '}
          {when}
          {order.quantity > 1 && ` · x${order.quantity}`}
        </p>

        {(order.player_id || order.server_id || order.email || order.order_code) && (
          <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
            {order.player_id && <CredentialField label="ID jugador" value={order.player_id} />}
            {order.server_id && <CredentialField label="Servidor" value={order.server_id} />}
            {order.email && <CredentialField label="Correo" value={order.email} />}
            {order.order_code && <CredentialField label="Código" value={order.order_code} />}
          </div>
        )}

        {order.gift_card_data && (
          <div className="mt-2.5 space-y-1.5 rounded-xl border border-fuchsia-400/20 bg-fuchsia-500/5 p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-fuchsia-300">Datos de la gift card entregada</p>
            <CredentialField value={order.gift_card_data} />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2.5 sm:items-end">
        <span className="font-display text-xl font-bold text-[#e0ae3e]">${total.toFixed(2)}</span>
        <div className="flex flex-wrap gap-1.5 sm:justify-end">
          {order.receipt_url && (
            <button type="button" onClick={() => onOpenReceipt(order)} className={`${btn} flex-1 border border-[#283042] bg-white/[0.03] text-white hover:bg-white/[0.07] sm:flex-none`}>
              <Eye className="h-3.5 w-3.5" /> Comprobante
            </button>
          )}
          {order.status === 'pending_approval' && (
            <>
              <button type="button" disabled={acting} onClick={() => onReject(order)} className={`${btn} flex-1 border border-rose-400/45 text-rose-400 hover:bg-rose-400/10 sm:flex-none`}>
                <X className="h-3.5 w-3.5" /> Rechazar
              </button>
              <button type="button" disabled={acting} onClick={() => onApprove(order)} className={`${btn} w-full bg-emerald-600 text-white hover:bg-emerald-500 sm:w-auto`}>
                {acting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Aprobar pago
              </button>
            </>
          )}
          {order.status === 'processing' && (
            <button type="button" disabled={acting} onClick={() => onDeliver(order)} className={`${btn} w-full bg-[#1a8cff] text-white hover:bg-[#3a9cff] sm:w-auto`}>
              {acting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PackageCheck className="h-3.5 w-3.5" />}
              {isGiftCard ? 'Cargar datos y entregar' : 'Marcar entregado'}
            </button>
          )}
          {order.status === 'delivered' && (
            <button type="button" disabled={notifyingId === order.id} onClick={() => onNotify(order)} className={`${btn} flex-1 bg-[#25D366] text-white hover:bg-[#20bd5a] sm:flex-none`}>
              <MessageCircle className="h-3.5 w-3.5" /> Notificar por WhatsApp
            </button>
          )}
          <button
            type="button"
            disabled={acting}
            onClick={() => onDelete(order)}
            title="Eliminar pedido (por ejemplo, si fue una prueba)"
            aria-label="Eliminar pedido"
            className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] border border-[#283042] text-[#647086] transition-colors hover:border-rose-400/45 hover:text-rose-400 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}
