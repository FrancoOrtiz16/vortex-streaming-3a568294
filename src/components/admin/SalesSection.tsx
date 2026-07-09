import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import { DollarSign, Clock, TrendingUp, Package } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import {
  ComposedChart, Bar, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';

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

interface ProviderCost {
  id: string;
  service_name: string;
  cost_per_account?: number | null;
  cost_per_profile?: number | null;
  profiles_per_account?: number | null;
  is_active: boolean;
  tipo?: string | null;
  service_id?: string | null;
  linked_subscription_id?: string | null;
}

export function SalesSection() {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [servicePrices, setServicePrices] = useState<ServicePrice>({});
  const [profileMap, setProfileMap] = useState<Map<string, string>>(new Map());
  const [providerCosts, setProviderCosts] = useState<ProviderCost[]>([]);
  const [providerAccounts, setProviderAccounts] = useState<Array<{ service_name: string; credential_email: string | null }>>([]);
  const [activeSubscriptions, setActiveSubscriptions] = useState<Subscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalRevenue, setTotalRevenue] = useState<number>(0);
  const [totalProviderCost, setTotalProviderCost] = useState<number>(0);
  const [realProfit, setRealProfit] = useState<number>(0);
  const [margin, setMargin] = useState<number>(0);
  const [syncStatus, setSyncStatus] = useState('synced');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    const prevMonth = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    return `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}`;
  });
  const [periodMetrics, setPeriodMetrics] = useState({
    revenue: 0,
    providerCost: 0,
    profit: 0,
    margin: 0,
  });
  const [loadingRealSales, setLoadingRealSales] = useState(false);
  const isMountedRef = useRef(true);
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
  const AnimatedCard: any = isMobile ? 'div' : motion.div;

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

      const [
        { data: subsData, error: subsError },
        { data: servicesData, error: servicesError },
        { data: costsData, error: costsError },
        { data: profilesData, error: profilesError },
        { data: accountsData, error: accountsError },
      ] = await Promise.all([
        supabase.from('subscriptions' as any).select('id, user_id, service_name, status, next_renewal, created_at').order('created_at', { ascending: false }),
        supabase.from('services' as any).select('name, price'),
        supabase.from('provider_costs' as any).select('id, service_name, cost_per_account, cost_per_profile, profiles_per_account, tipo, is_active, service_id, linked_subscription_id'),
        supabase.from('profiles' as any).select('user_id, display_name, email'),
        supabase.from('provider_accounts' as any).select('service_name, credential_email'),
      ]);

      if (subsError) throw subsError;
      if (servicesError) throw servicesError;
      if (costsError) throw costsError;
      if (profilesError) throw profilesError;
      if (accountsError) throw accountsError;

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

        const mapped = (subsData as unknown as SubscriptionRow[] | null)?.map((s) => ({
          id: s.id,
          user_id: s.user_id,
          service_name: s.service_name,
          status: s.status,
          created_at: s.created_at,
          proxima_fecha: s.next_renewal,
        })) || [];
        setSubscriptions(mapped);

        const pMap = new Map<string, string>();
        ((profilesData as any[]) || []).forEach((p: any) => {
          if (p.user_id) {
            pMap.set(p.user_id, p.display_name || p.email || p.user_id.slice(0, 8).toUpperCase());
          }
        });
        setProfileMap(pMap);
        setProviderCosts((costsData as unknown as ProviderCost[] | null) || []);
        setProviderAccounts((accountsData as unknown as Array<{ service_name: string; credential_email: string | null }> | null) || []);

        const prices: ServicePrice = {};
        type ServiceRow = { name: string; price: number };
        ((servicesData as unknown as ServiceRow[] | null) || []).forEach((s) => {
          if (!s) return;
          prices[s.name.toLowerCase()] = s.price;
        });
        setServicePrices(prices);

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
    // fetch active subscriptions separately for KPI calculations
    const fetchActive = async () => {
      try {
        const { data, error } = await supabase
          .from('subscriptions' as any)
          .select('id, user_id, service_name, status, created_at, credential_email, service_id')
          .eq('status', 'active');
        if (error) throw error;
        if (isMountedRef.current) setActiveSubscriptions((data as unknown as Subscription[]) || []);
      } catch (err) {
        console.error('[SalesSection] fetchActive error', err);
      }
    };
    void fetchActive();
    return () => {
      isMountedRef.current = false;
    };
  }, [fetchSubscriptionsAndPrices]);

  // re-fetch active subscriptions whenever base subscriptions change (realtime updates)
  useEffect(() => {
    const fetchActive = async () => {
      try {
        const { data, error } = await supabase
          .from('subscriptions' as any)
          .select('id, user_id, service_name, status, created_at, credential_email, service_id')
          .eq('status', 'active');
        if (error) throw error;
        if (isMountedRef.current) setActiveSubscriptions((data as unknown as Subscription[]) || []);
      } catch (err) {
        console.error('[SalesSection] fetchActive error', err);
      }
    };
    void fetchActive();
  }, [subscriptions]);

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

    const handleProviderCostsRealtime = async (payload: unknown) => {
      const eventType = (payload as { eventType?: string }).eventType;
      console.debug('[SalesSection] Realtime provider_costs event:', eventType, payload);
      if (!isMountedRef.current) return;
      await fetchSubscriptionsAndPrices();
      markUpdated();
    };

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, handleSubscriptionRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, handleServicesRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'provider_costs' }, handleProviderCostsRealtime)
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

  const fetchRealSalesForMonth = useCallback(async (monthKey: string) => {
    setLoadingRealSales(true);
    try {
      const [year, month] = monthKey.split('-').map(Number);
      const startDate = new Date(year, month - 1, 1).toISOString();
      const endDate = new Date(year, month, 1).toISOString();

      const { data: paymentsData, error: paymentsError } = await supabase
        .from('payment_history' as any)
        .select('amount')
        .eq('status', 'approved')
        .eq('is_renewal', false)
        .gte('created_at', startDate)
        .lt('created_at', endDate);

      if (paymentsError) throw paymentsError;

      const payments = (paymentsData as any[]) || [];
      const revenue = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

      const { data: costLogData, error: costLogError } = await supabase
        .from('provider_cost_history_log' as any)
        .select('total_cost')
        .lt('changed_at', endDate)
        .order('changed_at', { ascending: false })
        .limit(1);

      if (costLogError) throw costLogError;

      const providerCost = (costLogData && costLogData[0])
        ? Number(costLogData[0].total_cost) || 0
        : 0;

      const profit = revenue - providerCost;
      const margin = revenue === 0 ? 0 : (profit / revenue) * 100;

      if (isMountedRef.current) {
        setPeriodMetrics({ revenue, providerCost, profit, margin });
      }
    } catch (err) {
      console.error('[SalesSection] fetchRealSalesForMonth error:', err);
      if (isMountedRef.current) {
        setPeriodMetrics({ revenue: 0, providerCost: 0, profit: 0, margin: 0 });
      }
    } finally {
      if (isMountedRef.current) setLoadingRealSales(false);
    }
  }, []);

  useEffect(() => {
    fetchRealSalesForMonth(selectedMonth);
  }, [selectedMonth, fetchRealSalesForMonth]);

  const monthOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    const nowDate = new Date();
    for (let i = 0; i < 6; i++) {
      const d = new Date(nowDate.getFullYear(), nowDate.getMonth() - i, 1);
      const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('es-VE', { month: 'long', year: 'numeric' });
      opts.push({ value, label: label.charAt(0).toUpperCase() + label.slice(1) });
    }
    return opts;
  }, []);

  const activeSubscriptionCountByEmail = useMemo(() => {
    const counts: Record<string, number> = {};
    subscriptions.forEach((sub) => {
      const email = (sub as any).credential_email?.trim?.().toLowerCase?.() || '';
      if (!email) return;
      if (sub.status === 'active' || sub.status === 'confirmed') {
        counts[email] = (counts[email] || 0) + 1;
      }
    });
    return counts;
  }, [subscriptions]);

  const getProviderCost = useCallback((subscription: Subscription & { credential_email?: string | null; service_id?: string | null }): number => {
    const name = subscription.service_name?.toLowerCase() || '';
    const email = subscription.credential_email?.trim().toLowerCase() || '';

    const linkedCost = providerCosts.find(
      (c) => c.is_active && c.tipo === 'profile' && c.linked_subscription_id === (subscription as any).id
    );

    if (linkedCost) {
      return linkedCost.cost_per_profile ?? linkedCost.cost_per_account ?? 0;
    }

    const profileCost = subscription.service_id
      ? providerCosts.find(
          (c) => c.is_active && c.tipo === 'profile' && c.service_id === subscription.service_id
        )
      : null;

    if (profileCost) {
      return profileCost.cost_per_profile ?? profileCost.cost_per_account ?? 0;
    }

    let accountCost: ProviderCost | null = null;
    if (email) {
      const accountEntry = providerAccounts.find((acc) => acc.credential_email?.trim().toLowerCase() === email);
      if (accountEntry) {
        accountCost = providerCosts.find(
          (c) => c.is_active && c.tipo === 'account' && c.service_name?.toLowerCase() === accountEntry.service_name?.toLowerCase()
        ) || null;
      }
    }

    if (accountCost) {
      const activeCount = Math.max(1, activeSubscriptionCountByEmail[email] || 1);
      return (accountCost.cost_per_account ?? 0) / activeCount;
    }

    const exactCost = providerCosts.find(
      (c) => c.is_active && c.service_name?.toLowerCase() === name
    );
    if (exactCost) {
      return exactCost.cost_per_profile ?? exactCost.cost_per_account ?? 0;
    }

    const partialCost = providerCosts.find(
      (c) => c.is_active && name.includes(c.service_name?.toLowerCase() || '')
    );
    return partialCost ? (partialCost.cost_per_profile ?? partialCost.cost_per_account ?? 0) : 0;
  }, [activeSubscriptionCountByEmail, providerAccounts, providerCosts]);

  

  const recomputeTotals = useCallback((activeSubs: Subscription[]) => {
    let revenue = 0;

    activeSubs.forEach((sub) => {
      const price = servicePrices[sub.service_name.toLowerCase()] || 0;
      revenue += price;
    });

    const providerCostSum = providerCosts
      .filter((c) => c.is_active)
      .reduce((sum, c) => sum + (c.cost_per_account ?? 0), 0);
    const profit = revenue - providerCostSum;
    const marginPct = revenue === 0 ? 0 : (profit / revenue) * 100;

    setTotalRevenue(revenue);
    setTotalProviderCost(providerCostSum);
    setRealProfit(profit);
    setMargin(marginPct);
  }, [servicePrices, providerCosts]);

  useEffect(() => {
    recomputeTotals(activeSubscriptions);
  }, [activeSubscriptions, recomputeTotals]);

  const monthlyRevenue = useMemo(() => {
    return subscriptions
      .filter((sub) => new Date(sub.created_at) >= thisMonth)
      .reduce((sum, sub) => {
        const price = servicePrices[sub.service_name.toLowerCase()] || 0;
        return sum + price;
      }, 0);
  }, [subscriptions, servicePrices, thisMonth]);

  const monthlyCosts = useMemo(() => {
    return providerCosts
      .filter((c) => c.is_active)
      .reduce((sum, c) => sum + (c.cost_per_account ?? 0), 0);
  }, [providerCosts]);

  const monthlyProfit = useMemo(() => {
    return monthlyRevenue - monthlyCosts;
  }, [monthlyRevenue, monthlyCosts]);

  const marginPercentage = useMemo(() => {
    if (monthlyRevenue === 0) return 0;
    return (monthlyProfit / monthlyRevenue) * 100;
  }, [monthlyProfit, monthlyRevenue]);

  // totalProviderCost is managed via state and updated by recomputeTotals

  const pendingCount = useMemo(() => {
    return subscriptions.filter(
      (sub) => sub.status === 'pending_approval' || sub.status === 'pending'
    ).length;
  }, [subscriptions]);

  const top3Services = useMemo(() => {
    if (subscriptions.length === 0) return [];
    const map: Record<string, { 
      count: number; revenue: number; profit: number 
    }> = {};
    
    subscriptions.forEach((sub) => {
      const price = servicePrices[sub.service_name.toLowerCase()] || 0;
      const cost = getProviderCost(sub as any);
      const profit = price - cost;
      
      if (!map[sub.service_name]) {
        map[sub.service_name] = { count: 0, revenue: 0, profit: 0 };
      }
      map[sub.service_name].count += 1;
      map[sub.service_name].revenue += price;
      map[sub.service_name].profit += profit;
    });
    
    return Object.entries(map)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 3)
      .map(([name, data]) => ({ name, ...data }));
  }, [subscriptions, servicePrices, getProviderCost]);

  const weeklyData = useMemo(() => {
    const days = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const dayData: { [key: string]: { ventas: number; costos: number; ganancia: number } } = {};

    days.forEach((day, idx) => {
      const dayDate = new Date(thisWeekStart);
      dayDate.setDate(thisWeekStart.getDate() + idx);
      const dayStartDate = new Date(dayDate);
      dayStartDate.setHours(0, 0, 0, 0);
      const dayStart = dayStartDate.getTime();
      const dayEndDate = new Date(dayDate);
      dayEndDate.setHours(23, 59, 59, 999);
      const dayEnd = dayEndDate.getTime();

      const daySubs = subscriptions.filter((sub) => {
        const subDate = new Date(sub.created_at).getTime();
        return subDate >= dayStart && subDate <= dayEnd;
      });

      const daySales = daySubs.reduce((sum, sub) => {
        const price = servicePrices[sub.service_name.toLowerCase()] || 0;
        return sum + price;
      }, 0);

      const dayCosts = daySubs.reduce((sum, sub) => {
        const cost = getProviderCost(sub as any);
        return sum + cost;
      }, 0);

      dayData[day] = { 
        ventas: Math.round(daySales), 
        costos: Math.round(dayCosts),
        ganancia: Math.round(daySales - dayCosts),
      };
    });

    return ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((day) => ({
      day,
      ventas: dayData[day].ventas,
      costos: dayData[day].costos,
      ganancia: dayData[day].ganancia,
    }));
  }, [subscriptions, servicePrices, thisWeekStart, getProviderCost]);

  const maxWeeklySales = useMemo(() => {
    return Math.max(1, ...weeklyData.map((item) => Math.max(item.ventas, item.costos)));
  }, [weeklyData]);

  const recentSubscriptions = useMemo(() => {
    return [...subscriptions]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 5);
  }, [subscriptions]);

  const metrics = [
    {
      label: 'Ingresos brutos',
      value: `$${totalRevenue.toFixed(2)}`,
      icon: DollarSign,
      color: 'text-white',
      labelClass: 'text-muted-foreground',
    },
    {
      label: 'Costos proveedor',
      value: `$${totalProviderCost.toFixed(2)}`,
      icon: TrendingUp,
      color: 'text-red-500',
      labelClass: 'text-muted-foreground',
    },
    {
      label: 'Ganancia real',
      value: `$${realProfit.toFixed(2)}`,
      icon: Package,
      color: 'text-emerald-400',
      labelClass: 'text-muted-foreground',
    },
    {
      label: 'Margen',
      value: `${margin.toFixed(1)}%`,
      icon: Clock,
      color: 'text-blue-500',
      labelClass: 'text-muted-foreground',
    },
  ];

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4 sm:mb-6">
        <div className="flex items-center gap-3">
          <TrendingUp className="w-5 h-5 text-primary" />
          <div>
            <h2 className="font-display font-bold text-xl">Ventas</h2>
            <p className="text-sm text-muted-foreground">Resumen del rendimiento y pedidos recientes</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <div
            className={`w-2 h-2 rounded-full ${
              syncStatus === 'synced'
                ? 'bg-emerald-400'
                : syncStatus === 'updated'
                  ? 'bg-primary'
                  : 'bg-destructive'
            }`}
          />
          <span className="text-muted-foreground">
            {syncStatus === 'synced' && 'En sincronización'}
            {syncStatus === 'updated' && 'Actualizado'}
            {syncStatus === 'error' && 'Error'}
          </span>
        </div>
      </div>

      <div className="admin-kpi-grid grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric, index) => {
          const Icon = metric.icon;
          const cardMotionProps = {
            initial: isMobile ? false : { opacity: 0, y: 20 },
            animate: { opacity: 1, y: 0 },
            transition: { duration: 0.25, delay: isMobile ? 0 : Math.min(index * 0.04, 0.15) },
          };

          return (
            <AnimatedCard
              key={metric.label}
              {...cardMotionProps}
              className="admin-card relative p-3 sm:p-4 min-w-0"
            >
              <div className="flex items-start justify-between gap-2 mb-2 sm:mb-3">
                <span className={`kpi-label ${metric.labelClass} truncate`}>{metric.label}</span>
                <Icon className={`w-4 h-4 flex-shrink-0 ${metric.color}`} />
              </div>
              <p className={`font-semibold text-[17px] sm:text-[20px] truncate ${metric.color}`}>{metric.value}</p>
            </AnimatedCard>
          );
        })}
        <AnimatedCard
          initial={isMobile ? false : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: isMobile ? 0 : 0.2 }}
          className="admin-card p-3 sm:p-4 mt-4"
          style={{ gridColumn: '1 / -1' }}
        >
          <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
            <div>
              <span className="kpi-label text-muted-foreground">Ventas reales del período</span>
              <p className="text-[11px] text-muted-foreground/70 mt-0.5">
                Solo ventas nuevas (sin renovaciones)
              </p>
            </div>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-secondary text-xs border border-border focus:border-primary focus:outline-none"
            >
              {monthOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          {loadingRealSales ? (
            <p className="text-sm text-muted-foreground">Calculando...</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Ingresos brutos</p>
                <p className="mt-1 font-semibold text-[16px] text-white">${periodMetrics.revenue.toFixed(2)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Costos proveedor</p>
                <p className="mt-1 font-semibold text-[16px] text-red-400">${periodMetrics.providerCost.toFixed(2)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Ganancia real</p>
                <p className="mt-1 font-semibold text-[16px] text-emerald-400">${periodMetrics.profit.toFixed(2)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Margen</p>
                <p className="mt-1 font-semibold text-[16px] text-blue-400">{periodMetrics.margin.toFixed(1)}%</p>
              </div>
            </div>
          )}
        </AnimatedCard>
        <AnimatedCard
          initial={isMobile ? false : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: isMobile ? 0 : 0.2 }}
          className="admin-card relative overflow-hidden w-full p-3 sm:p-4"
          style={{
            background: 'rgba(255,255,255,0.03)',
            border: '0.5px solid rgba(255,255,255,0.07)',
            borderRadius: '8px',
            gridColumn: '1 / -1',
            minWidth: 0,
          }}
        >
          <div style={{ fontSize: '10px', color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase', letterSpacing: '.4px', marginBottom: '10px' }}>
            Top 3 Servicios
          </div>
          {top3Services.length === 0 ? (
            <span style={{ fontSize: '13px', color: 'rgba(255,255,255,0.4)' }}>Sin datos</span>
          ) : (
            top3Services.map((svc, i) => (
              <div
                key={svc.name}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  marginBottom: i < top3Services.length - 1 ? '8px' : 0,
                  flexWrap: 'wrap',
                  minWidth: 0,
                }}
              >
                <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.3)', width: '14px', flexShrink: 0 }}>{i + 1}</span>
                <span style={{ fontSize: '12px', color: '#fff', flex: '1 1 140px', fontWeight: 500, minWidth: 0, wordBreak: 'break-word' }}>{svc.name}</span>
                <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', whiteSpace: 'nowrap' }}>{svc.count} ventas</span>
                <span style={{ fontSize: '12px', color: '#22c55e', fontWeight: 500, whiteSpace: 'nowrap' }}>
                  ${svc.profit.toFixed(2)}
                </span>
              </div>
            ))
          )}
        </AnimatedCard>
      </div>

      {/* Formula display */}
      <div className="mt-3 sm:mt-4 text-xs text-muted-foreground px-1 sm:px-2">
        Ganancia = Ingresos (${monthlyRevenue.toFixed(2)}) - Costos proveedor ($
        {monthlyCosts.toFixed(2)})
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr] mt-3 sm:mt-4">
        <AnimatedCard
          {...(isMobile ? {} : {
            initial: { opacity: 0, y: 20 },
            animate: { opacity: 1, y: 0 },
            transition: { duration: 0.25, delay: 0.4 },
          })}
          className="admin-card p-3 sm:p-4"
        >
          <h3 className="font-display font-semibold text-sm mb-3 sm:mb-4">Tendencia — última semana</h3>
          <div className="h-[200px] sm:h-[160px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={weeklyData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.35)' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.35)' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: '#07070f',
                    border: '0.5px solid rgba(255,255,255,0.1)',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                  labelStyle={{ color: 'rgba(255,255,255,0.6)' }}
                  formatter={(value: number, name: string) => [
                    '$' + value.toFixed(2),
                    name === 'ventas' ? 'Ingresos' 
                      : name === 'costos' ? 'Costos' 
                      : 'Ganancia real'
                  ]}
                />
                <Legend
                  wrapperStyle={{
                    fontSize: '11px',
                    color: 'rgba(255,255,255,0.4)',
                    width: '100%',
                    paddingTop: '6px',
                  }}
                  iconSize={8}
                  formatter={(value) => 
                    value === 'ventas' ? 'Ingresos' 
                    : value === 'costos' ? 'Costos' 
                    : 'Ganancia real'
                  }
                />
                <Bar dataKey="ventas" fill="#1a6fff" opacity={0.8} radius={[3,3,0,0]} maxBarSize={32} />
                <Bar dataKey="costos" fill="#ef4444" opacity={0.6} radius={[3,3,0,0]} maxBarSize={32} />
                <Line
                  type="monotone"
                  dataKey="ganancia"
                  stroke="#22c55e"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                  strokeDasharray="4 2"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 flex gap-4 text-[11px]">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-sm" style={{ backgroundColor: '#1a6fff' }} />
              <span className="text-muted-foreground">Ingresos</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-sm" style={{ backgroundColor: 'rgba(239,68,68,0.4)' }} />
              <span className="text-muted-foreground">Costos</span>
            </div>
          </div>
        </AnimatedCard>

        <AnimatedCard
          {...(isMobile ? {} : {
            initial: { opacity: 0, y: 20 },
            animate: { opacity: 1, y: 0 },
            transition: { duration: 0.25, delay: 0.5 },
          })}
          className="admin-card p-3 sm:p-4"
        >
          <h3 className="font-display font-semibold text-sm mb-3 sm:mb-4">Suscripciones recientes</h3>
          <div className="overflow-x-auto">
            <table className="min-w-[420px] sm:min-w-full border-separate border-spacing-0">
              <thead>
                <tr className="border-b border-border/50">
                  <th className="text-left px-2 sm:px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    Servicio
                  </th>
                  <th className="text-left px-2 sm:px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    Usuario
                  </th>
                  <th className="text-right px-2 sm:px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    Precio
                  </th>
                  <th className="hidden sm:table-cell text-left px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    Fecha
                  </th>
                  <th className="text-center px-2 sm:px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                    Estado
                  </th>
                </tr>
              </thead>
              <tbody>
                {recentSubscriptions.map((subscription) => {
                  const price = servicePrices[subscription.service_name.toLowerCase()] || 0;
                  const clientName = profileMap.get(subscription.user_id)
                    || subscription.user_id.slice(0, 8).toUpperCase();
                  const statusLabel =
                    subscription.status === 'pending_approval' ? 'Pendiente' : subscription.status;
                  const statusClass =
                    subscription.status === 'active'
                      ? 'bg-emerald-500/10 text-emerald-300'
                      : subscription.status === 'pending' || subscription.status === 'pending_approval'
                        ? 'bg-amber-500/10 text-amber-300'
                        : 'bg-white/5 text-muted-foreground';

                  return (
                    <tr key={subscription.id} className="border-b border-white/5 last:border-0">
                      <td className="px-2 sm:px-3 py-3 text-sm text-foreground max-w-[140px] break-words">{subscription.service_name}</td>
                      <td className="px-2 sm:px-3 py-3 text-sm text-muted-foreground max-w-[140px] break-words">{clientName}</td>
                      <td className="px-2 sm:px-3 py-3 text-right font-semibold text-[#1a6fff] whitespace-nowrap">${price.toFixed(2)}</td>
                      <td className="hidden sm:table-cell px-3 py-3 text-sm text-muted-foreground whitespace-nowrap">
                        {new Date(subscription.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-2 sm:px-3 py-3 text-center">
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
        </AnimatedCard>
      </div>
    </div>
  );
}
