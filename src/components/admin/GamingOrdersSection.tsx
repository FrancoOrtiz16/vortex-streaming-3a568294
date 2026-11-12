import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Loader2, Search } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { approveGamingOrder, rejectGamingOrder, markGamingOrderDelivered, deleteGamingOrder } from '@/services/gamingOrderService';
import { notifyGamingOrderByWhatsApp } from '@/lib/gamingOrderWhatsapp';
import { GamingOrderCard, timeAgo, type GamingTopupOrder } from './GamingOrderCard';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';
import { DeliverGiftCardModal } from './DeliverGiftCardModal';
import { resolveReceiptPublicUrl } from './receiptPreviewUtils';
import { getPromoCodeTextsByIds } from '@/lib/promoCodes';

// 'work' = lista de trabajo (por aprobar + en proceso), la vista por defecto.
type StatusFilter = 'work' | 'pending_approval' | 'processing' | 'delivered' | 'rejected';
const WORK_STATUSES = ['pending_approval', 'processing'];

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
  /** Fecha del pedido más reciente del cliente. */
  lastAt: string;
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
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('work');
  const [search, setSearch] = useState('');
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

  const clientLabelOf = (order: GamingTopupOrder) => {
    const profile = profilesByUserId[order.user_id];
    return profile?.display_name || profile?.email || order.email || `Cliente ${order.user_id.slice(0, 8)}`;
  };

  // Buscador: cliente, juego, ID de jugador, servidor, correo o código.
  const matchesSearch = (order: GamingTopupOrder) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const profile = profilesByUserId[order.user_id];
    return [
      order.product_name, order.player_id, order.server_id, order.email, order.order_code,
      profile?.display_name, profile?.email,
    ].some((v) => (v || '').toLowerCase().includes(q));
  };

  const counts = useMemo(() => {
    const by = (st: string) => orders.filter((o) => o.status === st);
    const pending = by('pending_approval');
    const delivered = by('delivered');
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const oldestPending = pending.reduce<string | null>(
      (min, o) => (!min || new Date(o.created_at).getTime() < new Date(min).getTime() ? o.created_at : min),
      null,
    );
    return {
      pending: pending.length,
      processing: by('processing').length,
      delivered: delivered.length,
      deliveredThisMonth: delivered.filter((o) => new Date(o.delivered_at || o.created_at).getTime() >= monthStart).length,
      rejected: by('rejected').length,
      oldestPending,
    };
  }, [orders]);

  // Lista de trabajo: sin agrupar, los más antiguos primero (los que más
  // esperan arriba).
  const workList = useMemo(() => {
    const oldestFirst = (a: GamingTopupOrder, b: GamingTopupOrder) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    const list = orders.filter(matchesSearch);
    return {
      pending: list.filter((o) => o.status === 'pending_approval').sort(oldestFirst),
      processing: list.filter((o) => o.status === 'processing').sort(oldestFirst),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, search, profilesByUserId]);

  // Historial (entregados / rechazados): agrupado por cliente, el más
  // reciente arriba.
  const groupedOrders = useMemo(() => {
    if (statusFilter !== 'delivered' && statusFilter !== 'rejected') return [];
    const groups: OrderUserGroup[] = [];
    const indexByUserId = new Map<string, number>();

    orders.filter((o) => o.status === statusFilter && matchesSearch(o)).forEach((order) => {
      const existingIndex = indexByUserId.get(order.user_id);
      if (existingIndex !== undefined) {
        groups[existingIndex].orders.push(order);
        return;
      }

      const profile = profilesByUserId[order.user_id];
      const displayName = clientLabelOf(order);
      indexByUserId.set(order.user_id, groups.length);
      groups.push({
        user_id: order.user_id,
        display_name: displayName,
        email: profile?.email ?? null,
        initials: getInitials(displayName),
        orders: [order],
        lastAt: order.delivered_at || order.created_at,
      });
    });

    return groups;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, statusFilter, search, profilesByUserId]);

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

  const cardProps = {
    promoCodeTextById,
    actingId,
    notifyingId,
    onApprove: handleApprove,
    onReject: handleReject,
    onDeliver: handleDeliver,
    onNotify: handleNotify,
    onOpenReceipt: openReceiptModal,
    onDelete: handleDelete,
  };

  const tiles: Array<{ value: StatusFilter; label: string; count: number; hint: string; tone?: string }> = [
    {
      value: 'pending_approval',
      label: 'Por aprobar',
      count: counts.pending,
      hint: counts.oldestPending ? `El más antiguo ${timeAgo(counts.oldestPending)}` : 'Nada pendiente',
      tone: counts.pending > 0 ? 'text-amber-400' : undefined,
    },
    { value: 'processing', label: 'En proceso', count: counts.processing, hint: counts.processing > 0 ? 'Falta recargar' : 'Nada pendiente', tone: counts.processing > 0 ? 'text-blue-300' : undefined },
    { value: 'delivered', label: 'Entregados', count: counts.delivered, hint: `${counts.deliveredThisMonth} este mes` },
    { value: 'rejected', label: 'Rechazados', count: counts.rejected, hint: counts.rejected > 0 ? 'Ver historial' : '—' },
  ];

  const workSection = (title: string, hint: string, list: GamingTopupOrder[]) => (
    <section className="space-y-2.5">
      <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold text-white">
        {title} <span className="font-sans text-xs font-medium text-[#647086]">· {hint}</span>
      </h2>
      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[#283042] px-4 py-5 text-center text-sm text-[#98a1b3]">Nada por aquí.</p>
      ) : (
        list.map((order) => <GamingOrderCard key={order.id} order={order} clientLabel={clientLabelOf(order)} {...cardProps} />)
      )}
    </section>
  );

  return (
    <div className="space-y-4 text-white">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Día a día</p>
        <h1 className="mt-1.5 font-display text-2xl font-bold sm:text-[28px]">Pedidos gaming</h1>
        <p className="mt-0.5 text-[13px] text-[#98a1b3]">Recargas y gift cards que compran tus clientes.</p>
        <ol className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-[#98a1b3]">
          {['Revisa el comprobante y aprueba', 'Recarga en el proveedor', 'Marca entregado y avisa'].map((step, i) => (
            <li key={step} className="inline-flex items-center gap-1.5">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-[#1a8cff]/15 font-display text-[11px] font-bold text-[#5aaeff]">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </div>

      {/* Cifras: tocar una filtra; tocarla de nuevo vuelve a la lista de trabajo. */}
      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 lg:grid-cols-4">
        {tiles.map((t) => {
          const active = statusFilter === t.value;
          return (
            <button
              key={t.value}
              type="button"
              onClick={() => setStatusFilter(active ? 'work' : t.value)}
              className={`rounded-2xl border bg-gradient-to-b from-[#0f131b] to-[#080b12] px-4 py-3 text-left transition hover:border-[#1a8cff]/50 ${
                t.value === 'pending_approval' && t.count > 0 ? 'border-amber-400/35' : 'border-[#283042]'
              } ${active ? 'ring-1 ring-inset ring-[#1a8cff]' : ''}`}
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">{t.label}</p>
              <p className={`mt-0.5 font-display text-[22px] font-bold leading-tight ${t.tone ?? 'text-white'}`}>{t.count}</p>
              <p className="truncate text-[11px] text-[#98a1b3]">{t.hint}</p>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Buscar pedido</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647086]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente, juego, ID de jugador o código…"
            className="h-[38px] w-full rounded-full border border-[#283042] bg-white/[0.04] pl-10 pr-4 text-[13px] text-white outline-none placeholder:text-[#647086] focus:border-[#1a8cff]"
          />
        </label>
        {statusFilter !== 'work' && (
          <button
            type="button"
            onClick={() => setStatusFilter('work')}
            className="inline-flex h-[38px] items-center rounded-full border border-[#283042] bg-white/[0.04] px-4 text-[13px] font-semibold text-white hover:bg-white/[0.08]"
          >
            ← Lista de trabajo
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : statusFilter === 'work' || statusFilter === 'pending_approval' || statusFilter === 'processing' ? (
        <div className="space-y-5">
          {statusFilter !== 'processing' && workSection('Por aprobar', 'los más antiguos primero', workList.pending)}
          {statusFilter !== 'pending_approval' && workSection('En proceso', 'aprobado, falta recargar', workList.processing)}
          {statusFilter === 'work' && WORK_STATUSES.every((st) => counts[st === 'pending_approval' ? 'pending' : 'processing'] === 0) && (
            <p className="text-center text-xs text-[#647086]">
              Todo al día. Los pedidos ya entregados están en "Entregados".
            </p>
          )}
        </div>
      ) : groupedOrders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#283042] p-8 text-center text-sm text-[#98a1b3]">
          No hay pedidos en este estado.
        </div>
      ) : (
        <div className="space-y-2.5">
          {groupedOrders.map((group) => {
            const isOpen = Boolean(expandedUsers[group.user_id]);
            return (
              <div key={group.user_id} className="overflow-hidden rounded-2xl border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12]">
                <button
                  type="button"
                  onClick={() => toggleUserExpanded(group.user_id)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-white/[0.02] sm:px-4"
                >
                  <span
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[13px] font-bold text-white"
                    style={{ backgroundColor: getAvatarColor(`${group.user_id}${group.display_name}`) }}
                  >
                    {group.initials}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-white">{group.display_name}</span>
                    <span className="block truncate text-xs text-[#647086]">Último: {timeAgo(group.lastAt)}</span>
                  </span>
                  <span className="whitespace-nowrap rounded-full bg-white/5 px-2.5 py-0.5 text-[11px] font-semibold text-[#98a1b3]">
                    {group.orders.length} pedido{group.orders.length === 1 ? '' : 's'}
                  </span>
                  <ChevronDown className={`h-4 w-4 shrink-0 text-[#647086] transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>

                {isOpen && (
                  <div className="space-y-2.5 border-t border-[#1c2230] p-3 sm:p-4">
                    {group.orders.map((order) => (
                      <GamingOrderCard key={order.id} order={order} {...cardProps} />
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
