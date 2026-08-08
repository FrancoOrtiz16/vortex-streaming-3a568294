import { useEffect, useMemo, useState } from 'react';
import { Check, X, PackageCheck, Copy, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import { approveGamingOrder, rejectGamingOrder, markGamingOrderDelivered } from '@/services/gamingOrderService';

type GamingTopupOrder = Tables<'gaming_topup_orders'>;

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

export function GamingOrdersSection() {
  const [orders, setOrders] = useState<GamingTopupOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('pending_approval');
  const [actingId, setActingId] = useState<string | null>(null);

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

    setOrders((data as GamingTopupOrder[]) || []);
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
    setActingId(order.id);
    const result = await markGamingOrderDelivered(order.id);
    if (!result.ok) {
      toast.error(result.error || 'No se pudo marcar como entregado');
    } else {
      toast.success('Pedido marcado como entregado');
      await fetchOrders();
    }
    setActingId(null);
  };

  const copyPlayerId = (value: string, label = 'Dato') => {
    navigator.clipboard.writeText(value);
    toast.success(`${label} copiado`);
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
            <button
              key={tab.value}
              type="button"
              onClick={() => setStatusFilter(tab.value)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                active ? 'gradient-neon text-primary-foreground' : 'bg-secondary text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label} ({count})
            </button>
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
          {filtered.map((order) => (
            <div key={order.id} className="rounded-2xl border border-border bg-secondary/40 p-4">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display font-semibold text-white">{order.product_name}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${STATUS_STYLES[order.status] ?? ''}`}>
                      {order.status}
                    </span>
                    {order.order_code && <span className="text-xs text-slate-400">{order.order_code}</span>}
                  </div>
                  <div className="mt-2 flex items-center gap-2 flex-wrap text-sm">
                    <span className="text-slate-400">{order.quantity > 1 ? `x${order.quantity} · ` : ''}</span>
                    {order.player_id && (
                      <>
                        <span className="font-mono text-white bg-black/30 px-2 py-1 rounded-lg">{order.player_id}</span>
                        <button
                          type="button"
                          onClick={() => copyPlayerId(order.player_id!, 'Player ID')}
                          className="p-1.5 rounded-lg border border-border hover:border-primary hover:text-primary transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    {order.server_id && (
                      <span className="text-slate-400">Servidor: <span className="text-white font-mono">{order.server_id}</span></span>
                    )}
                    {order.email && (
                      <span className="text-slate-400 flex items-center gap-1.5">
                        Correo: <span className="text-white font-mono">{order.email}</span>
                        <button
                          type="button"
                          onClick={() => copyPlayerId(order.email!, 'Correo')}
                          className="p-1.5 rounded-lg border border-border hover:border-primary hover:text-primary transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    )}
                  </div>
                  {order.receipt_url && (
                    <a
                      href={order.receipt_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block mt-2 text-xs text-primary underline"
                    >
                      Ver comprobante
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-display font-bold text-lg text-white">
                    ${((order.custom_price ?? order.unit_price) * order.quantity).toFixed(2)}
                  </span>
                </div>
              </div>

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
                    <PackageCheck className="w-3.5 h-3.5" /> Marcar como entregado
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
