import { useEffect, useMemo, useState } from 'react';
import { Check, X, PackageCheck, Loader2, MessageCircle, Gift } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import { approveGamingOrder, rejectGamingOrder, markGamingOrderDelivered } from '@/services/gamingOrderService';
import { notifyGamingOrderByWhatsApp } from '@/lib/gamingOrderWhatsapp';
import { FilterChip } from './FilterChip';
import { CredentialField } from './CredentialField';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';
import { DeliverGiftCardModal } from './DeliverGiftCardModal';
import { resolveReceiptPublicUrl } from './receiptPreviewUtils';
import { getPromoCodeTextsByIds } from '@/lib/promoCodes';

// discount_percentage/promo_code_id son columnas nuevas (supabase/promo_codes_setup.sql),
// aún no reflejadas en los tipos generados de Supabase.
type GamingTopupOrder = Tables<'gaming_topup_orders'> & {
  discount_percentage?: number | null;
  promo_code_id?: string | null;
};

const STATUS_TABS: { value: string; label: string }[] = [
  { value: 'pending_approval', label: 'Pendientes' },
  { value: 'processing', label: 'En proceso' },
  { value: 'delivered', label: 'Entregados' },
  { value: 'rejected', label: 'Rechazados' },
];

const STATUS_STYLES: Record<string, string> = {
  pending_approval: 'bg-amber-500/20 text-amber-400',
  processing: 'bg-blue-500/20 text-blue-400',
  delivered: 'bg-emerald-500/20 text-emerald-400',
  rejected: 'bg-red-500/20 text-red-400',
};

const STATUS_ACCENT: Record<string, string> = {
  pending_approval: '#f59e0b',
  processing: '#3b82f6',
  delivered: '#10b981',
  rejected: '#ef4444',
};

const STATUS_LABELS: Record<string, string> = {
  pending_approval: 'Pendiente',
  processing: 'En proceso',
  delivered: 'Entregado',
  rejected: 'Rechazado',
};

export function GamingOrdersSection() {
  const [orders, setOrders] = useState<GamingTopupOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('pending_approval');
  const [actingId, setActingId] = useState<string | null>(null);

  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptModalLoading, setReceiptModalLoading] = useState(false);
  const [receiptModalError, setReceiptModalError] = useState<string | null>(null);
  const [selectedReceiptUrl, setSelectedReceiptUrl] = useState<string | null>(null);
  const [receiptOwnerLabel, setReceiptOwnerLabel] = useState('');
  const [deletingReceipt, setDeletingReceipt] = useState(false);
  const [currentReceiptOrderId, setCurrentReceiptOrderId] = useState<string | null>(null);
  const [rawReceiptUrl, setRawReceiptUrl] = useState<string | null>(null);
  const [promoCodeTextById, setPromoCodeTextById] = useState<Record<string, string>>({});
  const [deliverModalOrder, setDeliverModalOrder] = useState<GamingTopupOrder | null>(null);
  const [deliverSaving, setDeliverSaving] = useState(false);
  const [notifyingId, setNotifyingId] = useState<string | null>(null);

  const fetchOrders = async () => {
    const { data, error } = await supabase
      .from('gaming_topup_orders')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      toast.error('Error cargando pedidos de recarga');
      setOrders([]);
      return;
    }

    const rows = (data as GamingTopupOrder[]) || [];
    setOrders(rows);

    const promoIds = rows.map((o) => o.promo_code_id).filter((id): id is string => Boolean(id));
    if (promoIds.length > 0) {
      getPromoCodeTextsByIds(promoIds).then((map) => setPromoCodeTextById((prev) => ({ ...prev, ...map })));
    }
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await fetchOrders();
      setLoading(false);
    };
    void load();

    const channel = supabase
      .channel('gaming-orders-admin-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gaming_topup_orders' }, () => {
        fetchOrders();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const filtered = useMemo(
    () => orders.filter((o) => o.status === statusFilter),
    [orders, statusFilter],
  );

  const handleApprove = async (order: GamingTopupOrder) => {
    setActingId(order.id);
    const result = await approveGamingOrder(order.id);
    if (!result.ok) {
      toast.error(result.error || 'No se pudo aprobar el pedido');
    } else {
      toast.success('Pedido aprobado, ahora está en proceso');
      await fetchOrders();
    }
    setActingId(null);
  };

  const handleReject = async (order: GamingTopupOrder) => {
    const confirmed = window.confirm('¿Rechazar este pedido de recarga?');
    if (!confirmed) return;
    setActingId(order.id);
    const result = await rejectGamingOrder(order.id);
    if (!result.ok) {
      toast.error(result.error || 'No se pudo rechazar el pedido');
    } else {
      toast.success('Pedido rechazado');
      await fetchOrders();
    }
    setActingId(null);
  };

  const handleDeliver = async (order: GamingTopupOrder) => {
    if (order.category === 'gift_card') {
      setDeliverModalOrder(order);
      return;
    }

    setActingId(order.id);
    const result = await markGamingOrderDelivered(order.id);
    if (!result.ok) {
      toast.error(result.error || 'No se pudo marcar como entregado');
    } else {
      toast.success('Pedido marcado como entregado');
      void handleNotify(order, { silent: true });
      await fetchOrders();
    }
    setActingId(null);
  };

  const handleConfirmGiftCardDelivery = async (giftCardData: string) => {
    if (!deliverModalOrder) return;
    setDeliverSaving(true);
    const result = await markGamingOrderDelivered(deliverModalOrder.id, undefined, giftCardData);
    if (!result.ok) {
      toast.error(result.error || 'No se pudo marcar como entregado');
    } else {
      toast.success('Gift card marcada como entregada');
      void handleNotify({ ...deliverModalOrder, category: 'gift_card', gift_card_data: giftCardData }, { silent: true });
      await fetchOrders();
      setDeliverModalOrder(null);
    }
    setDeliverSaving(false);
  };

  const handleNotify = async (order: GamingTopupOrder, opts?: { silent?: boolean }) => {
    setNotifyingId(order.id);
    const result = await notifyGamingOrderByWhatsApp(order);
    if (!result.ok) {
      toast.error(result.error || 'No se pudo abrir WhatsApp para notificar al cliente');
    } else if (!opts?.silent) {
      toast.success('Se abrió WhatsApp con el mensaje para el cliente');
    }
    setNotifyingId(null);
  };

  const openReceiptModal = async (order: GamingTopupOrder) => {
    setReceiptModalOpen(true);
    setReceiptModalLoading(true);
    setReceiptModalError(null);
    setSelectedReceiptUrl(null);
    setReceiptOwnerLabel(`${order.product_name}${order.order_code ? ` · ${order.order_code}` : ''}`);
    setCurrentReceiptOrderId(order.id);
    setRawReceiptUrl(order.receipt_url ?? null);

    try {
      if (!order.receipt_url) {
        setReceiptModalError('No se encontró comprobante para este pedido.');
        return;
      }

      const normalizedReceiptUrl = await resolveReceiptPublicUrl(order.receipt_url);
      if (!normalizedReceiptUrl) {
        setReceiptModalError('No se pudo resolver la URL del comprobante.');
      } else {
        setSelectedReceiptUrl(normalizedReceiptUrl);
      }
    } catch (err: unknown) {
      console.error('[GamingOrdersSection] openReceiptModal error:', err);
      setReceiptModalError(err instanceof Error ? err.message : 'Error cargando el comprobante');
    } finally {
      setReceiptModalLoading(false);
    }
  };

  const closeReceiptModal = () => {
    setReceiptModalOpen(false);
    setSelectedReceiptUrl(null);
    setReceiptModalError(null);
    setReceiptModalLoading(false);
    setReceiptOwnerLabel('');
    setCurrentReceiptOrderId(null);
    setRawReceiptUrl(null);
  };

  const handleDeleteReceipt = async () => {
    if (!rawReceiptUrl || !currentReceiptOrderId) return;
    setDeletingReceipt(true);
    try {
      const possibleMarkers = ['/object/public/receipts/', '/object/sign/receipts/'];
      const matchedMarker = possibleMarkers.find((marker) => rawReceiptUrl.includes(marker));

      let storagePath: string | null = null;
      if (matchedMarker) {
        const markerIndex = rawReceiptUrl.indexOf(matchedMarker);
        storagePath = rawReceiptUrl.slice(markerIndex + matchedMarker.length).split('?')[0];
      } else if (!rawReceiptUrl.startsWith('http')) {
        storagePath = rawReceiptUrl.replace(/^\/+/, '');
      }

      if (storagePath) {
        const { error: storageError } = await supabase.storage.from('receipts').remove([storagePath]);
        if (storageError) {
          console.warn('[GamingOrdersSection] Error borrando archivo del storage:', storageError);
        }
      }

      const { error } = await supabase
        .from('gaming_topup_orders')
        .update({ receipt_url: null })
        .eq('id', currentReceiptOrderId);
      if (error) throw error;

      toast.success('Comprobante eliminado correctamente');
      closeReceiptModal();
      await fetchOrders();
    } catch (err: unknown) {
      console.error('[GamingOrdersSection] handleDeleteReceipt error:', err);
      toast.error(err instanceof Error ? err.message : 'Error eliminando el comprobante');
    } finally {
      setDeletingReceipt(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h2 className="font-display font-bold text-xl">Pedidos Gaming</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Revisa el comprobante, recarga manualmente en la plataforma del proveedor y marca como entregado.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 mb-6">
        {STATUS_TABS.map((tab) => {
          const count = orders.filter((o) => o.status === tab.value).length;
          const active = statusFilter === tab.value;
          return (
            <FilterChip key={tab.value} active={active} onClick={() => setStatusFilter(tab.value)}>
              {tab.label} ({count})
            </FilterChip>
          );
        })}
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-border bg-secondary/40 p-8 text-center text-sm text-muted-foreground">
          No hay pedidos en este estado.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((order) => {
            const isGiftCard = order.category === 'gift_card';
            const hasClientData = Boolean(order.player_id || order.server_id || order.email || order.quantity > 1);

            return (
              <div
                key={order.id}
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
                      onClick={() => openReceiptModal(order)}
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
                          onClick={() => handleApprove(order)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" /> Aprobar pago
                        </button>
                        <button
                          type="button"
                          disabled={actingId === order.id}
                          onClick={() => handleReject(order)}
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
                        onClick={() => handleDeliver(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
                      >
                        <PackageCheck className="w-3.5 h-3.5" /> {isGiftCard ? 'Cargar datos y entregar' : 'Marcar como entregado'}
                      </button>
                    )}
                    {order.status === 'delivered' && (
                      <button
                        type="button"
                        disabled={notifyingId === order.id}
                        onClick={() => handleNotify(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-semibold transition-colors disabled:opacity-50"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> Notificar por WhatsApp
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <DeliverGiftCardModal
        isOpen={!!deliverModalOrder}
        productLabel={deliverModalOrder ? `${deliverModalOrder.product_name}${deliverModalOrder.order_code ? ` · ${deliverModalOrder.order_code}` : ''}` : ''}
        saving={deliverSaving}
        onClose={() => setDeliverModalOrder(null)}
        onConfirm={handleConfirmGiftCardDelivery}
      />

      <ReceiptPreviewModal
        isOpen={receiptModalOpen}
        loading={receiptModalLoading}
        error={receiptModalError}
        receiptUrl={selectedReceiptUrl}
        ownerLabel={receiptOwnerLabel}
        deleting={deletingReceipt}
        onClose={closeReceiptModal}
        onDelete={handleDeleteReceipt}
      />
    </div>
  );
}
