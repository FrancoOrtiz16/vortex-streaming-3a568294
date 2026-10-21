import { useNavigate } from 'react-router-dom';
import { CreditCard, CalendarClock, Gamepad2, MessageSquareText, DollarSign, ShoppingCart, Warehouse, BadgePercent, Settings, BarChart3, CheckCircle2, type LucideIcon } from 'lucide-react';
import { useAdminPendingCounts } from '@/hooks/admin/useAdminPendingCounts';

interface Task {
  label: string;
  hint: string;
  count: number;
  to: string;
  icon: LucideIcon;
  urgent?: boolean;
}

const QUICK_LINKS: Array<{ label: string; to: string; icon: LucideIcon }> = [
  { label: 'Ventas', to: '/admin-access/sales', icon: BarChart3 },
  { label: 'Stock', to: '/admin-access/stock', icon: Warehouse },
  { label: 'Promociones', to: '/admin-access/bundle-promotions', icon: BadgePercent },
  { label: 'Ajustes', to: '/admin-access/settings', icon: Settings },
];

/** Resumen operativo: qué requiere atención hoy. Usa la misma fuente de
 * contadores que el menú lateral y la barra inferior (useAdminPendingCounts). */
export function OverviewSection() {
  const navigate = useNavigate();
  const c = useAdminPendingCounts();

  const tasks: Task[] = [
    { label: 'Pagos por aprobar', hint: 'Revisa comprobantes y entrega credenciales', count: c.paymentsToApprove, to: '/admin-access/subscriptions', icon: CreditCard, urgent: true },
    { label: 'Recargas gaming pendientes', hint: 'Procesa y marca como entregadas', count: c.gamingOrdersPending, to: '/admin-access/gaming-orders', icon: Gamepad2, urgent: true },
    { label: 'Vencen en 7 días', hint: 'Contacta a los clientes para renovar', count: c.subscriptionsDueSoon, to: '/admin-access/subscriptions', icon: CalendarClock, urgent: true },
    { label: 'Comentarios por moderar', hint: 'Aprueba o rechaza reseñas', count: c.pendingReviews, to: '/admin-access/reviews', icon: MessageSquareText },
    { label: 'Carritos abandonados', hint: 'Clientes que no terminaron su compra', count: c.abandonedCarts, to: '/admin-access/abandoned-carts', icon: ShoppingCart },
    { label: 'Costos de proveedor inactivos', hint: 'Revisa si deben reactivarse', count: c.inactiveProviderCosts, to: '/admin-access/provider-costs', icon: DollarSign },
  ];

  const urgentTotal = tasks.filter((t) => t.urgent).reduce((s, t) => s + t.count, 0);

  return (
    <div className="space-y-6">
      <div className="kpis">
        {tasks.slice(0, 4).map((t) => (
          <button key={t.label} type="button" onClick={() => navigate(t.to)} className={`text-left ${t.urgent && t.count > 0 ? 'kpi-crit' : ''}`}>
            <p className="kpi-label">{t.label}</p>
            <p className="kpi-value tnum">{c.loading ? '…' : t.count}</p>
          </button>
        ))}
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">
          {c.loading ? 'Cargando pendientes…' : urgentTotal > 0 ? `Tienes ${urgentTotal} tarea${urgentTotal === 1 ? '' : 's'} urgente${urgentTotal === 1 ? '' : 's'}` : 'Todo al día'}
        </h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {tasks.map((t) => {
            const done = !c.loading && t.count === 0;
            return (
              <button
                key={t.label}
                type="button"
                onClick={() => navigate(t.to)}
                className="flex items-center gap-3 rounded-lg border border-border bg-card/60 p-3 text-left transition-colors hover:bg-card"
              >
                {done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-muted-foreground" /> : <t.icon className={`h-5 w-5 shrink-0 ${t.urgent ? 'text-amber-400' : 'text-primary'}`} />}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">{t.label}</p>
                  <p className="truncate text-xs text-muted-foreground">{done ? 'Nada pendiente' : t.hint}</p>
                </div>
                <span className={`tnum rounded-full px-2 py-0.5 text-xs font-bold ${done ? 'text-muted-foreground' : t.urgent ? 'bg-amber-500/20 text-amber-400' : 'bg-primary/15 text-primary'}`}>
                  {c.loading ? '…' : t.count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Accesos rápidos</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {QUICK_LINKS.map((l) => (
            <button key={l.to} type="button" onClick={() => navigate(l.to)} className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card/60 p-4 text-sm text-foreground hover:bg-card">
              <l.icon className="h-5 w-5 text-primary" />
              {l.label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
