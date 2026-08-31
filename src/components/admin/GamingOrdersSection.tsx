import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { approveGamingOrder, rejectGamingOrder, markGamingOrderDelivered, deleteGamingOrder } from '@/services/gamingOrderService';
import { notifyGamingOrderByWhatsApp } from '@/lib/gamingOrderWhatsapp';
import { FilterChip } from './FilterChip';
import { GamingOrderCard, type GamingTopupOrder } from './GamingOrderCard';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';
import { DeliverGiftCardModal } from './DeliverGiftCardModal';
import { resolveReceiptPublicUrl } from './receiptPreviewUtils';
import { getPromoCodeTextsByIds } from '@/lib/promoCodes';

const STATUS_TABS: { value: string; label: string }[] = [
  { value: 'pending_approval', label: 'Pendientes' },
  { value: 'processing', label: 'En proceso' },
  { value: 'delivered', label: 'Entregados' },
  { value: 'rejected', label: 'Rechazados' },
];

interface OrderUserProfile {
  display_name: string | null;
  email: string | null;
}

interface OrderUserGroup {
  user_id: string;
  display_name: string;
  email: string | null;
  initials: string;
  orders: GamingTopupOrder[];
}

const AVATAR_PALETTE = ['#2F6FED', '#8B5CF6', '#EF4444', '#F59E0B', '#22C55E'];

function getInitials(label: string) {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'US';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

function getAvatarColor(seed: string) {
  const index = Array.from(seed).reduce((sum, char) => sum + char.charCodeAt(0), 0) % AVATAR_PALETTE.length;
  return AVATAR_PALETTE[index];
}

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
  const [profilesByUserId, setProfilesByUserId] = useState<Record<string, OrderUserProfile>>({});
  const [expandedUsers, setExpandedUsers] = useState<Record<string, boolean>>({});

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

    // Para agrupar los pedidos por cliente (mismo formato que Suscripciones):
    // se necesita el nombre/correo de perfil, no el correo cargado en el pedido.
    const userIds = Array.from(new Set(rows.map((o) => o.user_id).filter(Boolean)));
    if (userIds.length > 0) {
      const { data: profilesData, error: profilesError } = await supabase
        .from('profiles')
        .select('user_id, display_name, email')
        .in('user_id', userIds);
      if (!profilesError) {
        const map: Record<string, OrderUserProfile> = {};
        (profilesData || []).forEach((p) => {
          map[p.user_id] = { display_name: p.display_name, email: p.email };
        });
        setProfilesByUserId(map);
      }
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

  const groupedOrders = useMemo(() => {
    const groups: OrderUserGroup[] = [];
    const indexByUserId = new Map<string, number>();

    filtered.forEach((order) => {
      const existingIndex = indexByUserId.get(order.user_id);
      if (existingIndex !== undefined) {
        groups[existingIndex].orders.push(order);
        return;
      }

      const profile = profilesByUserId[order.user_id];
      const displayName = profile?.display_name || profile?.email || order.email || `Cliente ${order.user_id.slice(0, 8)}`;
      indexByUserId.set(order.user_id, groups.length);
      groups.push({
        user_id: order.user_id,
        display_name: displayName,
        email: profile?.email ?? null,
        initials: getInitials(displayName),
        orders: [order],
      });
    });

    return groups;
  }, [filtered, profilesByUserId]);

  const toggleUserExpanded = (userId: string) => {
    setExpandedUsers((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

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

  const handleDelete = async (order: GamingTopupOrder) => {
    const confirmed = window.confirm(
      `¿Eliminar el pedido ${order.order_code || order.id}? Esta acción no se puede deshacer.`
    );
    if (!confirmed) return;
    setActingId(order.id);
    const result = await deleteGamingOrder(order.id);
    if (!result.ok) {
      toast.error(result.error || 'No se pudo eliminar el pedido');
    } else {
      toast.success('Pedido eliminado');
      await fetchOrders();
    }
    setActingId(null);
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
      ) : groupedOrders.length === 0 ? (
        <div className="rounded-3xl border border-border bg-secondary/40 p-8 text-center text-sm text-muted-foreground">
          No hay pedidos en este estado.
        </div>
      ) : (
        <div className="space-y-3">
          {groupedOrders.map((group) => {
            const isOpen = Boolean(expandedUsers[group.user_id]);
            return (
              <div key={group.user_id} className="rounded-3xl border border-border bg-secondary/40">
                <button
                  type="button"
                  onClick={() => toggleUserExpanded(group.user_id)}
                  className="w-full flex flex-col gap-3 px-4 py-4 sm:px-5 sm:flex-row sm:items-center sm:justify-between text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="flex h-11 w-11 items-center justify-center rounded-full text-sm font-semibold text-white shrink-0"
                      style={{ backgroundColor: getAvatarColor(`${group.user_id}${group.display_name}`) }}
                    >
                      {group.initials}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{group.display_name}</p>
                      <p className="text-xs text-slate-400 truncate">{group.email || 'Correo no disponible'}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="rounded-full bg-white/5 px-3 py-1 text-xs text-slate-300">
                      {group.orders.length} pedido{group.orders.length === 1 ? '' : 's'}
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white">
                      {isOpen ? 'Ocultar' : 'Ver pedidos'}
                      <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </span>
                  </div>
                </button>

                {isOpen && (
                  <div className="space-y-3 px-4 pb-4 sm:px-5">
                    {group.orders.map((order) => (
                      <GamingOrderCard
                        key={order.id}
                        order={order}
                        promoCodeTextById={promoCodeTextById}
                        actingId={actingId}
                        notifyingId={notifyingId}
                        onApprove={handleApprove}
                        onReject={handleReject}
                        onDeliver={handleDeliver}
                        onNotify={handleNotify}
                        onOpenReceipt={openReceiptModal}
                        onDelete={handleDelete}
                      />
                    ))}
                  </div>
                )}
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
