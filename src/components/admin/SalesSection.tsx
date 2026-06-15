import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import { DollarSign, Clock, TrendingUp, Package } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface Subscription {
  id: string;
  user_id: string;
  service_name: string;
  status: string;
  created_at: string;
  proxima_fecha?: string;
}

interface ServicePrice {
  [key: string]: number;
}

export function SalesSection() {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [servicePrices, setServicePrices] = useState<ServicePrice>({});
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState('synced');
  const isMountedRef = useRef(true);
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const markUpdated = useCallback(() => {
    setSyncStatus('updated');
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }
    syncTimeoutRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setSyncStatus('synced');
      }
      syncTimeoutRef.current = null;
    }, 1200);
  }, []);

  const fetchSubscriptionsAndPrices = useCallback(async () => {
    try {
      setSyncStatus('syncing');
      const timeoutId = setTimeout(() => {
        if (isMountedRef.current) {
          setLoading(false);
          setSyncStatus('synced');
        }
      }, 8000);

      const [{ data: subsData, error: subsError }, { data: servicesData, error: servicesError }] = await Promise.all([
        supabase.from('subscriptions').select('id, user_id, service_name, status, next_renewal, created_at').order('created_at', { ascending: false }),
        supabase.from('services').select('name, price'),
      ]);

      if (subsError) throw subsError;
      if (servicesError) throw servicesError;

      if (isMountedRef.current) {
        clearTimeout(timeoutId);
        type SubscriptionRow = {
          id: string;
          user_id: string;
          service_name: string;
          status: string;
          created_at: string;
          next_renewal?: string;
        };

        const mapped = (subsData as SubscriptionRow[] | null)?.map((s) => ({
          id: s.id,
          user_id: s.user_id,
          service_name: s.service_name,
          status: s.status,
          created_at: s.created_at,
          proxima_fecha: s.next_renewal,
        })) || [];
        setSubscriptions(mapped);
      }

      const prices: ServicePrice = {};
      type ServiceRow = { name: string; price: number };
      (servicesData as ServiceRow[] | null || []).forEach((s) => {
        if (!s) return;
        prices[s.name.toLowerCase()] = s.price;
      });
      if (isMountedRef.current) setServicePrices(prices);

      if (isMountedRef.current) {
        setSyncStatus('synced');
        setLoading(false);
      }
    } catch (err) {
      console.error('[SalesSection] Fetch error:', err);
      if (isMountedRef.current) {
        toast.error('Error cargando métricas');
        setSyncStatus('error');
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    fetchSubscriptionsAndPrices();
    return () => {
      isMountedRef.current = false;
    };
  }, [fetchSubscriptionsAndPrices]);

  useEffect(() => {
    console.debug('[SalesSection] Setting up Realtime channel');

    const channel = supabase.channel('subscriptions-changes');

    const handleSubscriptionRealtime = (payload: unknown) => {
      const eventType = (payload as { eventType?: string }).eventType;
      const newRecord = (payload as { new?: Subscription }).new;
      const oldRecord = (payload as { old?: Subscription }).old;
      console.debug('[SalesSection] Realtime subscription event:', eventType, newRecord, oldRecord);
      if (!isMountedRef.current) return;

      setSubscriptions((prev) => {
        if (eventType === 'INSERT' && newRecord) {
          return [newRecord, ...prev];
        }
        if (eventType === 'UPDATE' && newRecord) {
          return prev.map((sub) => (sub.id === newRecord.id ? newRecord : sub));
        }
        if (eventType === 'DELETE' && oldRecord) {
          return prev.filter((sub) => sub.id !== oldRecord.id);
        }
        return prev;
      });

      markUpdated();
    };

    const handleServicesRealtime = async (payload: unknown) => {
      const eventType = (payload as { eventType?: string }).eventType;
      console.debug('[SalesSection] Realtime services event:', eventType, payload);
      if (!isMountedRef.current) return;
      await fetchSubscriptionsAndPrices();
      markUpdated();
    };

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, handleSubscriptionRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, handleServicesRealtime)
      .subscribe((status) => {
        console.debug('[SalesSection] Realtime channel status:', status);
      });

    return () => {
      console.debug('[SalesSection] Cleaning up Realtime channel');
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current);
        syncTimeoutRef.current = null;
      }
      supabase.removeChannel(channel);
    };
  }, [fetchSubscriptionsAndPrices, markUpdated]);

  const now = useMemo(() => new Date(), []);
  const thisMonth = useMemo(() => new Date(now.getFullYear(), now.getMonth(), 1), [now]);
  const thisWeekStart = useMemo(() => {
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - now.getDay());
    return weekStart;
  }, [now]);

  const monthlyRevenue = useMemo(() => {
    return subscriptions
      .filter((sub) => new Date(sub.created_at) >= thisMonth)
      .reduce((sum, sub) => {
        const price = servicePrices[sub.service_name.toLowerCase()] || 0;
        return sum + price;
      }, 0);
  }, [subscriptions, servicePrices, thisMonth]);

  const pendingCount = useMemo(() => {
    return subscriptions.filter(
      (sub) => sub.status === 'pending_approval' || sub.status === 'pending'
    ).length;
  }, [subscriptions]);

  const topService = useMemo(() => {
    if (subscriptions.length === 0) return '—';
    const counts: ServicePrice = {};
    subscriptions.forEach((sub) => {
      counts[sub.service_name] = (counts[sub.service_name] || 0) + 1;
    });
    return Object.keys(counts).reduce((a, b) => (counts[a] > counts[b] ? a : b));
  }, [subscriptions]);

  const weeklyData = useMemo(() => {
    const days = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const dayData: { [key: string]: number } = {};

    days.forEach((day, idx) => {
      const dayDate = new Date(thisWeekStart);
      dayDate.setDate(thisWeekStart.getDate() + idx);
      const dayStartDate = new Date(dayDate);
      dayStartDate.setHours(0, 0, 0, 0);
      const dayStart = dayStartDate.getTime();
      const dayEndDate = new Date(dayDate);
      dayEndDate.setHours(23, 59, 59, 999);
      const dayEnd = dayEndDate.getTime();

      const daySales = subscriptions
        .filter((sub) => {
          const subDate = new Date(sub.created_at).getTime();
          return subDate >= dayStart && subDate <= dayEnd;
        })
        .reduce((sum, sub) => {
          const price = servicePrices[sub.service_name.toLowerCase()] || 0;
          return sum + price;
        }, 0);

      dayData[day] = Math.round(daySales);
    });

    return ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((day) => ({ day, ventas: dayData[day] }));
  }, [subscriptions, servicePrices, thisWeekStart]);

  const maxWeeklySales = useMemo(() => {
    return Math.max(1, ...weeklyData.map((item) => item.ventas));
  }, [weeklyData]);

  const recentSubscriptions = useMemo(() => {
    return [...subscriptions]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 5);
  }, [subscriptions]);

  const metrics = [
    { label: 'Ventas del mes', value: `$${monthlyRevenue.toFixed(2)}`, icon: DollarSign, color: 'text-emerald-400' },
    { label: 'Pedidos pendientes', value: pendingCount.toString(), icon: Clock, color: 'text-amber-400' },
    { label: 'Producto top', value: topService, icon: TrendingUp, color: 'text-foreground' },
    { label: 'Total pedidos', value: subscriptions.length.toString(), icon: Package, color: 'text-[#1a6fff]' },
  ];

  return (
    <div>
      <div className="flex items-center justify-between mb-6 gap-4">
        <div className="flex items-center gap-3">
          <TrendingUp className="w-5 h-5 text-primary" />
          <div>
            <h2 className="font-display font-bold text-xl">Ventas</h2>
            <p className="text-sm text-muted-foreground">Resumen del rendimiento y pedidos recientes</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <div className={`w-2 h-2 rounded-full ${
            syncStatus === 'synced' ? 'bg-emerald-400' :
            syncStatus === 'updated' ? 'bg-primary' :
            'bg-destructive'
          }`} />
          <span className="text-muted-foreground">
            {syncStatus === 'synced' && 'En sincronización'}
            {syncStatus === 'updated' && 'Actualizado'}
            {syncStatus === 'error' && 'Error'}
          </span>
        </div>
      </div>

      <div className="admin-kpi-grid">
        {metrics.map((metric, index) => {
          const Icon = metric.icon;
          const isTopService = metric.label === 'Producto top';

          return (
            <motion.div
              key={metric.label}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.08 }}
              className="admin-card relative overflow-hidden"
            >
              {syncStatus === 'updated' && (
                <motion.div
                  initial={{ opacity: 0.5 }}
                  animate={{ opacity: 0 }}
                  transition={{ duration: 0.6 }}
                  className="absolute inset-0 bg-primary/15"
                />
              )}
              <div className="flex items-start justify-between gap-3 mb-3">
                <span className="kpi-label">{metric.label}</span>
                <Icon className={`w-4 h-4 ${metric.color}`} />
              </div>
              <p className={`font-semibold ${isTopService ? 'text-[13px] text-foreground' : 'text-[20px]'} ${metric.color}`}>
                {metric.value}
              </p>
            </motion.div>
          );
        })}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="admin-card p-4"
        >
          <h3 className="font-display font-semibold text-sm mb-4">Tendencia — última semana</h3>
          <div className="grid h-[100px] grid-cols-7 items-end gap-3">
            {weeklyData.map((item) => {
              const normalized = item.ventas / maxWeeklySales;
              const heightValue = item.ventas > 0 ? Math.max(4, normalized * 100) : 4;
              const fill = item.ventas > 0 ? '#1a6fff' : 'rgba(26,111,255,0.15)';

              return (
                <div key={item.day} className="flex flex-col items-center gap-2">
                  <div className="flex h-full w-full items-end">
                    <div
                      className="w-full"
                      style={{
                        minHeight: 4,
                        height: `${heightValue}%`,
                        borderRadius: '3px 3px 0 0',
                        backgroundColor: fill,
                      }}
                    />
                  </div>
                  <span className="text-[9px] text-[rgba(255,255,255,0.3)]">{item.day}</span>
                </div>
              );
            })}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="admin-card p-4"
        >
          <h3 className="font-display font-semibold text-sm mb-4">Suscripciones recientes</h3>
          <div className="overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-0">
              <thead>
                <tr className="border-b border-border/50">
                  <th className="text-left px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Servicio</th>
                  <th className="text-left px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Usuario</th>
                  <th className="text-right px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Precio</th>
                  <th className="text-left px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Fecha</th>
                  <th className="text-center px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Estado</th>
                </tr>
              </thead>
              <tbody>
                {recentSubscriptions.map((subscription) => {
                  const price = servicePrices[subscription.service_name.toLowerCase()] || 0;
                  const shortUserId = subscription.user_id.slice(0, 8).toUpperCase();
                  const statusLabel = subscription.status === 'pending_approval' ? 'Pendiente' : subscription.status;
                  const statusClass = subscription.status === 'active'
                    ? 'bg-emerald-500/10 text-emerald-300'
                    : subscription.status === 'pending' || subscription.status === 'pending_approval'
                      ? 'bg-amber-500/10 text-amber-300'
                      : 'bg-white/5 text-muted-foreground';

                  return (
                    <tr key={subscription.id} className="border-b border-white/5 last:border-0">
                      <td className="px-3 py-3 text-sm text-foreground">{subscription.service_name}</td>
                      <td className="px-3 py-3 text-sm text-muted-foreground">{shortUserId}...</td>
                      <td className="px-3 py-3 text-right font-semibold text-[#1a6fff]">${price.toFixed(2)}</td>
                      <td className="px-3 py-3 text-sm text-muted-foreground">{new Date(subscription.created_at).toLocaleDateString()}</td>
                      <td className="px-3 py-3 text-center">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${statusClass}`}>
                          {statusLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
