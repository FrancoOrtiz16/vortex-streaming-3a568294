import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BadgePercent,
  CalendarClock,
  Check,
  CreditCard,
  DollarSign,
  Download,
  Gamepad2,
  MessageSquareText,
  Plus,
  Settings,
  ShoppingCart,
  Store,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useCurrency } from '@/context/CurrencyContext';
import { useAdminPendingCounts } from '@/hooks/admin/useAdminPendingCounts';
import { useBusinessSummary } from '@/hooks/sales/useBusinessSummary';
import { getDaysUntilExpiry } from '@/lib/trafficLightUtils';
import { getServiceStyles } from '@/lib/serviceStyles';

interface Task {
  label: string;
  hint: string;
  short: string;
  count: number;
  to: string;
  action: string;
  icon: LucideIcon;
  tone: 'warn' | 'info';
}

const QUICK_LINKS: Array<{ label: string; to: string; icon: LucideIcon }> = [
  { label: 'Stock', to: '/admin-access/stock', icon: Warehouse },
  { label: 'Promociones', to: '/admin-access/bundle-promotions', icon: BadgePercent },
  { label: 'Métodos de pago', to: '/admin-access/payments', icon: CreditCard },
  { label: 'Ajustes', to: '/admin-access/settings', icon: Settings },
];

const money = (n: number) => `$${n.toFixed(2)}`;

const initials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

const timeAgo = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const h = Math.floor(diff / 3_600_000);
  if (h < 1) return 'hace un momento';
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return `hace ${d} d`;
};

const card = 'rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12]';

/**
 * Inicio del panel: cifras del mes (las mismas de "Ventas", vía
 * useBusinessSummary), lo que hay que hacer hoy (solo lo pendiente; lo que
 * está en 0 se resume en una línea), lo que vence pronto, ventas recientes,
 * top del mes y accesos rápidos. Los contadores de pendientes son los mismos
 * del menú lateral y la barra inferior (useAdminPendingCounts).
 */
export function OverviewSection() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { convertToVES, formatMoney } = useCurrency();
  const c = useAdminPendingCounts();
  const {
    salesData,
    getSubscriptionValue,
    getProviderCost,
    totalRevenue,
    totalProfit,
    totalMargin,
    top3Services,
    recentSubscriptions,
  } = useBusinessSummary();

  const firstName = (
    (user?.user_metadata?.full_name as string | undefined) ||
    (user?.user_metadata?.name as string | undefined) ||
    (user?.user_metadata?.display_name as string | undefined) ||
    user?.email?.split('@')[0] ||
    ''
  ).trim().split(/\s+/)[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';
  const today = new Date().toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' });

  const tasks: Task[] = [
    { label: 'Pagos por aprobar', hint: 'Revisa comprobantes y entrega credenciales', short: 'Pagos', count: c.paymentsToApprove, to: '/admin-access/subscriptions?filtro=pagos', action: 'Revisar', icon: CreditCard, tone: 'warn' },
    { label: 'Recargas gaming pendientes', hint: 'Procesa y marca como entregadas', short: 'Recargas gaming', count: c.gamingOrdersPending, to: '/admin-access/gaming-orders', action: 'Procesar', icon: Gamepad2, tone: 'warn' },
    { label: 'Contactar renovaciones', hint: `${c.subscriptionsDueSoon} suscripcion${c.subscriptionsDueSoon === 1 ? '' : 'es'} vencen en 7 días`, short: 'Renovaciones', count: c.subscriptionsDueSoon, to: '/admin-access/subscriptions?filtro=vence', action: 'Ver lista', icon: CalendarClock, tone: 'warn' },
    { label: 'Envíos de proveedores', hint: 'Productos, precios, promociones o combos por aprobar', short: 'Proveedores', count: c.providerSubmissionsPending, to: '/admin-access/providers', action: 'Revisar', icon: Store, tone: 'warn' },
    { label: 'Comentarios por moderar', hint: 'Aprueba o rechaza reseñas', short: 'Comentarios', count: c.pendingReviews, to: '/admin-access/reviews', action: 'Moderar', icon: MessageSquareText, tone: 'info' },
    { label: 'Carritos abandonados', hint: 'Clientes que no terminaron su compra', short: 'Carritos', count: c.abandonedCarts, to: '/admin-access/abandoned-carts', action: 'Revisar', icon: ShoppingCart, tone: 'info' },
    { label: 'Costos de proveedor inactivos', hint: 'Revisa si deben reactivarse', short: 'Costos de proveedor', count: c.inactiveProviderCosts, to: '/admin-access/provider-costs', action: 'Revisar', icon: DollarSign, tone: 'info' },
  ];
  const pending = tasks.filter((t) => t.count > 0);
  const clear = tasks.filter((t) => t.count === 0);

  // Las que vencen primero (aprobadas y con fecha, de 0 a 7 días).
  const dueSoon = useMemo(() => {
    return salesData.subscriptions
      .filter((s) => (s.status === 'active' || s.status === 'confirmed') && s.proxima_fecha)
      .map((s) => ({ sub: s, days: getDaysUntilExpiry(s.proxima_fecha as string) }))
      .filter((x) => x.days >= 0 && x.days <= 7)
      .sort((a, b) => a.days - b.days)
      .slice(0, 5);
  }, [salesData.subscriptions]);

  const activeCount = salesData.subscriptions.filter((s) => s.status === 'active' || s.status === 'confirmed').length;
  const topMax = Math.max(1, ...top3Services.map((s) => s.profit));
  const loadingSales = salesData.loading;

  const tile = (name: string) => {
    const styles = getServiceStyles(name);
    return (
      <span
        className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] font-display text-xs font-bold"
        style={{ background: `${styles.accent}26`, color: styles.accent }}
      >
        {initials(name)}
      </span>
    );
  };

  return (
    <div className="space-y-3.5 text-white">
      {/* Saludo */}
      <section className="flex flex-wrap items-end justify-between gap-3 pb-1">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Inicio · {today}</p>
          <h1 className="mt-1.5 font-display text-[25px] font-bold leading-tight tracking-[-0.02em] sm:text-[30px]">
            {greeting}{firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="mt-0.5 text-sm text-[#98a1b3]">Esto es lo que necesita tu atención hoy.</p>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => navigate('/admin-access/sales')}
            className="inline-flex h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[11px] border border-[#283042] bg-white/[0.03] px-3.5 text-[13px] font-semibold hover:bg-white/[0.07] sm:flex-none"
          >
            <Download className="h-4 w-4" /> Exportar
          </button>
          <button
            type="button"
            onClick={() => navigate('/admin-access/subscriptions?nueva=1')}
            className="inline-flex h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[11px] bg-[#1a8cff] px-3.5 text-[13px] font-semibold hover:bg-[#3a9cff] sm:flex-none"
          >
            <Plus className="h-4 w-4" /> Nueva suscripción
          </button>
        </div>
      </section>

      {/* Cifras del mes */}
      <section className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 lg:grid-cols-4 lg:gap-3">
        <button
          type="button"
          onClick={() => navigate('/admin-access/sales')}
          className={`${card} border-emerald-400/30 bg-[radial-gradient(120%_80%_at_0_0,rgba(74,222,128,0.10),transparent_60%)] p-3.5 text-left sm:p-4`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Ganancia del mes</p>
          <p className="mt-1 font-display text-[21px] font-bold leading-tight text-emerald-400 sm:text-[26px]">{loadingSales ? '…' : money(totalProfit)}</p>
          <p className="text-xs text-[#98a1b3]">Margen {totalMargin.toFixed(0)}% · todo el negocio</p>
        </button>
        <button type="button" onClick={() => navigate('/admin-access/sales')} className={`${card} p-3.5 text-left sm:p-4`}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Ingresos del mes</p>
          <p className="mt-1 font-display text-[21px] font-bold leading-tight sm:text-[26px]">{loadingSales ? '…' : money(totalRevenue)}</p>
          <p className="text-xs text-[#98a1b3]">{formatMoney(convertToVES(totalRevenue), 'VES')}</p>
        </button>
        <button type="button" onClick={() => navigate('/admin-access/subscriptions')} className={`${card} p-3.5 text-left sm:p-4`}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Servicios activos</p>
          <p className="mt-1 font-display text-[21px] font-bold leading-tight sm:text-[26px]">{loadingSales ? '…' : activeCount}</p>
          <p className="text-xs text-[#98a1b3]">Suscripciones vigentes</p>
        </button>
        <button
          type="button"
          onClick={() => navigate('/admin-access/subscriptions?filtro=vence')}
          className={`${card} p-3.5 text-left sm:p-4 ${c.subscriptionsDueSoon > 0 ? 'border-amber-400/35' : ''}`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">Vencen en 7 días</p>
          <p className={`mt-1 font-display text-[21px] font-bold leading-tight sm:text-[26px] ${c.subscriptionsDueSoon > 0 ? 'text-amber-400' : ''}`}>
            {c.loading ? '…' : c.subscriptionsDueSoon}
          </p>
          <p className="text-xs text-[#98a1b3]">Para contactar y renovar</p>
        </button>
      </section>

      <section className="grid gap-3.5 lg:grid-cols-[1.25fr_1fr]">
        {/* Para hacer hoy */}
        <div className={`${card} p-4 sm:px-[18px]`}>
          <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold">
            Para hacer hoy
            <span className="ml-auto text-xs font-medium text-[#5aaeff]">
              {c.loading ? 'Cargando…' : pending.length === 0 ? 'Todo al día' : `${pending.length} pendiente${pending.length === 1 ? '' : 's'}`}
            </span>
          </h2>
          {!c.loading && pending.length === 0 && (
            <p className="mt-3 flex items-center gap-2 text-sm text-emerald-400"><Check className="h-4 w-4" /> No hay nada pendiente por ahora.</p>
          )}
          {pending.map((t) => (
            <div key={t.label} className="flex items-center gap-3 border-t border-[#1c2230] py-2.5 first-of-type:border-t-0">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${t.tone === 'warn' ? 'bg-amber-400/[0.12] text-amber-400' : 'bg-[#1a8cff]/[0.12] text-[#5aaeff]'}`}>
                <t.icon className="h-[18px] w-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{t.label}</p>
                <p className="truncate text-xs text-[#98a1b3]">{t.hint}</p>
              </div>
              <span className={`hidden font-display text-lg font-bold sm:inline ${t.tone === 'warn' ? 'text-amber-400' : 'text-[#5aaeff]'}`}>{t.count}</span>
              <button
                type="button"
                onClick={() => navigate(t.to)}
                className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-[9px] border border-[#283042] px-3 text-xs font-semibold hover:bg-white/[0.06]"
              >
                {t.action}
              </button>
            </div>
          ))}
          {!c.loading && clear.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-[#647086]">
              Al día:
              {clear.map((t) => (
                <span key={t.label} className="inline-flex h-[26px] items-center gap-1 rounded-full border border-emerald-400/20 bg-emerald-400/[0.07] px-2.5 text-emerald-400">
                  <Check className="h-3 w-3" /> {t.short}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Vencen pronto */}
        <div className={`${card} p-4 sm:px-[18px]`}>
          <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold">
            Vencen pronto
            <button type="button" onClick={() => navigate('/admin-access/subscriptions?filtro=vence')} className="ml-auto text-xs font-medium text-[#5aaeff]">
              Ver {c.subscriptionsDueSoon > 0 ? `las ${c.subscriptionsDueSoon}` : 'todas'} →
            </button>
          </h2>
          {dueSoon.length === 0 ? (
            <p className="mt-3 text-sm text-[#98a1b3]">{loadingSales ? 'Cargando…' : 'Nada vence en los próximos 7 días.'}</p>
          ) : (
            dueSoon.map(({ sub, days }) => (
              <div key={sub.id} className="flex items-center gap-3 border-t border-[#1c2230] py-2.5 first-of-type:border-t-0">
                {tile(sub.service_name)}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">{sub.service_name}</p>
                  <p className="truncate text-xs text-[#98a1b3]">
                    {salesData.profileMap.get(sub.user_id) || 'Cliente'} · VORTEX-{sub.id.slice(0, 8).toUpperCase()}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${days === 0 ? 'bg-rose-400/[0.12] text-rose-400' : 'bg-amber-400/[0.12] text-amber-400'}`}>
                  {days === 0 ? 'Hoy' : days === 1 ? '1 día' : `${days} días`}
                </span>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="grid gap-3.5 lg:grid-cols-3">
        {/* Ventas recientes */}
        <div className={`${card} p-4 sm:px-[18px]`}>
          <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold">
            Ventas recientes
            <button type="button" onClick={() => navigate('/admin-access/sales')} className="ml-auto text-xs font-medium text-[#5aaeff]">Ver todas →</button>
          </h2>
          {recentSubscriptions.length === 0 ? (
            <p className="mt-3 text-sm text-[#98a1b3]">{loadingSales ? 'Cargando…' : 'Todavía no hay ventas.'}</p>
          ) : (
            recentSubscriptions.slice(0, 4).map((sub) => {
              const price = getSubscriptionValue(sub as never);
              const cost = getProviderCost(sub as never);
              return (
                <div key={sub.id} className="flex items-center gap-3 border-t border-[#1c2230] py-2.5 first-of-type:border-t-0">
                  {tile(sub.service_name)}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold">{sub.service_name}</p>
                    <p className="text-xs text-[#98a1b3]">{timeAgo(sub.created_at)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-display text-sm font-bold text-[#e0ae3e]">{money(price)}</p>
                    {cost !== null && <p className="text-[11px] text-emerald-400">+{money(price - cost)}</p>}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Top del mes */}
        <div className={`${card} p-4 sm:px-[18px]`}>
          <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold">
            Top del mes <span className="ml-auto text-xs font-medium text-[#647086]">por ganancia</span>
          </h2>
          {top3Services.length === 0 ? (
            <p className="mt-3 text-sm text-[#98a1b3]">{loadingSales ? 'Cargando…' : 'Sin ventas este mes.'}</p>
          ) : (
            top3Services.slice(0, 3).map((svc) => (
              <div key={svc.name} className="mt-3">
                <div className="flex justify-between gap-2 text-[13px]">
                  <span className="truncate font-semibold">{svc.name}</span>
                  <span className="font-bold text-emerald-400">{money(svc.profit)}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                  <i className="block h-full rounded-full bg-gradient-to-r from-[#1a8cff] to-[#5aaeff]" style={{ width: `${Math.max(4, (svc.profit / topMax) * 100)}%` }} />
                </div>
                <p className="mt-1 text-[11px] text-[#647086]">{svc.count} venta{svc.count === 1 ? '' : 's'} · {money(svc.revenue)} facturado</p>
              </div>
            ))
          )}
        </div>

        {/* Accesos rápidos */}
        <div className={`${card} p-4 sm:px-[18px]`}>
          <h2 className="font-display text-[15px] font-semibold">Accesos rápidos</h2>
          <div className="mt-3 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">
            {[{ label: 'Ventas', to: '/admin-access/sales', icon: BarChart3 }, ...QUICK_LINKS.slice(0, 3)].map((l) => (
              <button
                key={l.to}
                type="button"
                onClick={() => navigate(l.to)}
                className="flex items-center gap-2.5 rounded-[14px] border border-[#283042] bg-white/[0.02] p-3 text-left text-[13px] font-semibold hover:border-[#1a8cff]/50 hover:bg-[#1a8cff]/[0.06]"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-[#1a8cff]/[0.12] text-[#5aaeff]"><l.icon className="h-4 w-4" /></span>
                <span className="min-w-0 leading-tight">{l.label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
