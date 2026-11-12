import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { parsePriceInput } from './resellerUtils';
import type { Tables } from '@/integrations/supabase/types';

type GamingTopupOrder = Tables<'gaming_topup_orders'>;

const STATUS_LABELS: Record<string, string> = {
  pending_approval: 'Pendiente',
  processing: 'En proceso',
  delivered: 'Entregado',
  rejected: 'Rechazado',
};

const STATUS_STYLES: Record<string, string> = {
  pending_approval: 'bg-amber-500/20 text-amber-400',
  processing: 'bg-blue-500/20 text-blue-400',
  delivered: 'bg-emerald-500/20 text-emerald-400',
  rejected: 'bg-red-500/20 text-red-400',
};

interface Props {
  userId: string;
}

export function ResellerGamingOrders({ userId }: Props) {
  const [orders, setOrders] = useState<GamingTopupOrder[]>([]);
  const [costByProduct, setCostByProduct] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    const [{ data: ordersData, error: ordersError }, { data: defaultsData }, { data: myPricesData }] = await Promise.all([
      supabase
        .from('gaming_topup_orders')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      supabase.from('gaming_reseller_price_defaults').select('gaming_product_id, custom_price, discount_percent'),
      supabase.from('gaming_reseller_prices').select('gaming_product_id, custom_price, discount_percent').eq('reseller_id', userId),
    ]);

    if (ordersError) {
      setOrders([]);
    } else {
      setOrders((ordersData as GamingTopupOrder[]) || []);
    }

    const { data: productsData } = await supabase.from('gaming_products').select('id, price');
    const basePrices: Record<string, number> = {};
    ((productsData ?? []) as Array<{ id: string; price: number }>).forEach((p) => {
      basePrices[p.id] = Number(p.price);
    });

    const byProduct: Record<string, number> = {};
    const applyRows = (rows: Array<{ gaming_product_id: string; custom_price: number | null; discount_percent: number | null }>) => {
      rows.forEach((row) => {
        if (row.custom_price !== null && row.custom_price !== undefined) {
          byProduct[row.gaming_product_id] = Number(row.custom_price);
          return;
        }
        if (row.discount_percent !== null && row.discount_percent !== undefined) {
          const base = basePrices[row.gaming_product_id];
          if (base !== undefined) {
            byProduct[row.gaming_product_id] = base * (1 - Number(row.discount_percent) / 100);
          }
        }
      });
    };
    applyRows((defaultsData ?? []) as any);
    applyRows((myPricesData ?? []) as any);
    setCostByProduct(byProduct);

    setLoading(false);
  }, [userId]);

  useEffect(() => {
    void loadOrders();

    const channel = supabase
      .channel('reseller-gaming-orders-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gaming_topup_orders', filter: `user_id=eq.${userId}` }, () => {
        void loadOrders();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, loadOrders]);

  const costOf = useCallback(
    (order: GamingTopupOrder) => {
      if (order.gaming_product_id && costByProduct[order.gaming_product_id] !== undefined) {
        return costByProduct[order.gaming_product_id] * order.quantity;
      }
      return null;
    },
    [costByProduct],
  );

  const handleSave = useCallback(async (order: GamingTopupOrder) => {
    const raw = drafts[order.id];
    if (raw === undefined) return;
    const salePrice = parsePriceInput(raw);
    if (raw.trim() !== '' && salePrice === null) {
      toast.error('El precio de venta debe ser un número mayor o igual a 0.');
      return;
    }

    setSavingId(order.id);
    const { error } = await supabase
      .from('gaming_topup_orders')
      .update({ reseller_sale_price: salePrice })
      .eq('id', order.id);
    setSavingId(null);

    if (error) {
      toast.error('No se pudo guardar el precio de venta');
      return;
    }

    toast.success('Precio guardado');
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[order.id];
      return next;
    });
    void loadOrders();
  }, [drafts, loadOrders]);

  const totalProfit = useMemo(() => {
    return orders.reduce((sum, order) => {
      if (order.status === 'rejected' || order.reseller_sale_price === null) return sum;
      const cost = costOf(order);
      if (cost === null) return sum;
      return sum + (Number(order.reseller_sale_price) - cost);
    }, 0);
  }, [orders, costOf]);

  if (loading) {
    return (
      <div className="rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12] px-4 py-10 text-center">
        <Loader2 className="h-5 w-5 animate-spin text-[#3B82F6] mx-auto" />
      </div>
    );
  }

  if (orders.length === 0) {
    return null;
  }

  return (
    <section className="rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12] p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold text-white">Mis Recargas Gaming</h2>
          <p className="text-xs text-slate-400 mt-1">{orders.length} pedido{orders.length !== 1 ? 's' : ''}</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] uppercase tracking-widest text-slate-400">Ganancia total</p>
          <p className="font-display font-bold text-lg text-emerald-400">${totalProfit.toFixed(2)}</p>
        </div>
      </div>

      <div className="space-y-2">
        {orders.map((order) => {
          const cost = costOf(order);
          const draftValue = drafts[order.id] ?? (order.reseller_sale_price !== null ? String(order.reseller_sale_price) : '');
          const salePrice = parsePriceInput(draftValue);
          const profit = salePrice !== null && cost !== null ? salePrice - cost : null;

          return (
            <div key={order.id} className="rounded-2xl border border-white/10 bg-white/[0.02] p-3 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-white">{order.product_name}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${STATUS_STYLES[order.status] ?? ''}`}>
                    {STATUS_LABELS[order.status] ?? order.status}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5 font-mono">
                  {[order.player_id, order.server_id, order.email].filter(Boolean).join(' · ')}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="text-xs text-slate-400 w-16">Costo: <span className="text-white">{cost !== null ? `$${cost.toFixed(2)}` : '—'}</span></div>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={draftValue}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))}
                  placeholder="Precio venta"
                  className="w-28 rounded-lg border border-white/10 bg-transparent px-2 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                />
                <div className={`text-xs w-16 ${profit !== null && profit < 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                  {profit !== null ? `$${profit.toFixed(2)}` : '—'}
                </div>
                <button
                  type="button"
                  onClick={() => handleSave(order)}
                  disabled={savingId === order.id}
                  className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
                >
                  Guardar
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
