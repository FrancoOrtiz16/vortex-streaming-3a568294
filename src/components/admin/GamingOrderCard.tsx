import { Check, X, PackageCheck, MessageCircle, Gift, Trash2 } from 'lucide-react';
import type { Tables } from '@/integrations/supabase/types';
import { CredentialField } from './CredentialField';

export type GamingTopupOrder = Tables<'gaming_topup_orders'> & {
  discount_percentage?: number | null;
  promo_code_id?: string | null;
};

export const STATUS_STYLES: Record<string, string> = {
  pending_approval: 'bg-amber-500/20 text-amber-400',
  processing: 'bg-blue-500/20 text-blue-400',
  delivered: 'bg-emerald-500/20 text-emerald-400',
  rejected: 'bg-red-500/20 text-red-400',
};

export const STATUS_ACCENT: Record<string, string> = {
  pending_approval: '#f59e0b',
  processing: '#3b82f6',
  delivered: '#10b981',
  rejected: '#ef4444',
};

export const STATUS_LABELS: Record<string, string> = {
  pending_approval: 'Pendiente',
  processing: 'En proceso',
  delivered: 'Entregado',
  rejected: 'Rechazado',
};

interface GamingOrderCardProps {
  order: GamingTopupOrder;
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

export function GamingOrderCard({
  order,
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
  const hasClientData = Boolean(order.player_id || order.server_id || order.email || order.quantity > 1);

  return (
    <div
      className="rounded-2xl border border-border bg-secondary/40 overflow-hidden border-l-4"
      style={{ borderLeftColor: STATUS_ACCENT[order.status] ?? 'transparent' }}
    >
      <div className="p-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-display font-semibold text-white text-[15px]">{order.product_name}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${STATUS_STYLES[order.status] ?? ''}`}>
                {STATUS_LABELS[order.status] ?? order.status}
              </span>
              {isGiftCard && (
                <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-500/15 border border-fuchsia-400/30 px-2 py-0.5 text-[9px] font-semibold uppercase text-fuchsia-200">
                  <Gift className="w-2.5 h-2.5" /> Gift Card
                </span>
              )}
              {order.promo_code_id && (
                <span
                  title={promoCodeTextById[order.promo_code_id] ? `Código: ${promoCodeTextById[order.promo_code_id]}` : undefined}
                  className="rounded-full bg-fuchsia-500/15 border border-fuchsia-400/30 px-2 py-0.5 text-[9px] font-semibold uppercase text-fuchsia-200"
                >
                  🎁 {promoCodeTextById[order.promo_code_id] || 'Código promo'}
                  {typeof order.discount_percentage === 'number' ? ` (${order.discount_percentage}%)` : ''}
                </span>
              )}
            </div>
            {order.order_code && <CredentialField label="Código" value={order.order_code} />}
          </div>

          <span className="font-display font-bold text-lg text-white shrink-0">
            ${((order.custom_price ?? order.unit_price) * order.quantity).toFixed(2)}
          </span>
        </div>

        {hasClientData && (
          <div className="mt-3 rounded-xl border border-white/5 bg-black/20 p-3 space-y-1.5">
            <p className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">Datos del cliente</p>
            {order.quantity > 1 && <span className="block text-slate-400 text-sm">Cantidad: x{order.quantity}</span>}
            {order.player_id && <CredentialField label="ID del jugador" value={order.player_id} />}
            {order.server_id && <CredentialField label="ID del servidor" value={order.server_id} />}
            {order.email && <CredentialField label="Correo" value={order.email} />}
          </div>
        )}

        {order.gift_card_data && (
          <div className="mt-3 rounded-xl border border-fuchsia-400/20 bg-fuchsia-500/5 p-3 space-y-1.5">
            <p className="text-[10px] uppercase tracking-wide text-fuchsia-300 font-semibold">Datos de la gift card entregada</p>
            <CredentialField value={order.gift_card_data} />
          </div>
        )}

        {order.receipt_url && (
          <button
            type="button"
            onClick={() => onOpenReceipt(order)}
            className="inline-block mt-2 text-xs text-primary underline text-left"
          >
            Ver comprobante
          </button>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          {order.status === 'pending_approval' && (
            <>
              <button
                type="button"
                disabled={actingId === order.id}
                onClick={() => onApprove(order)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" /> Aprobar pago
              </button>
              <button
                type="button"
                disabled={actingId === order.id}
                onClick={() => onReject(order)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-destructive text-destructive text-xs font-semibold hover:bg-destructive/10 transition-colors disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" /> Rechazar
              </button>
            </>
          )}
          {order.status === 'processing' && (
            <button
              type="button"
              disabled={actingId === order.id}
              onClick={() => onDeliver(order)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              <PackageCheck className="w-3.5 h-3.5" /> {isGiftCard ? 'Cargar datos y entregar' : 'Marcar como entregado'}
            </button>
          )}
          {order.status === 'delivered' && (
            <button
              type="button"
              disabled={notifyingId === order.id}
              onClick={() => onNotify(order)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <MessageCircle className="w-3.5 h-3.5" /> Notificar por WhatsApp
            </button>
          )}
          <button
            type="button"
            disabled={actingId === order.id}
            onClick={() => onDelete(order)}
            title="Eliminar pedido (por ejemplo, si fue una prueba)"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/10 text-slate-400 text-xs font-semibold hover:border-destructive hover:text-destructive transition-colors disabled:opacity-50 ml-auto"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
