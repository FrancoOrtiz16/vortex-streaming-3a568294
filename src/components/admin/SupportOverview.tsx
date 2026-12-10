import { ArrowRight, CalendarClock, ClipboardList, Gamepad2, ReceiptText, RefreshCw, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { UseQueryResult } from '@tanstack/react-query';
import type { SupportPriority, SupportWorkspace } from '@/hooks/admin/useSupportWorkspace';

const queues = {
  receipts: { title: 'Comprobantes por verificar', short: 'Verificar pago', url: '/admin-access/receipts', icon: ReceiptText, tone: 'warning' },
  orders: { title: 'Pedidos pendientes de entrega', short: 'Revisar pedido', url: '/admin-access/orders', icon: ClipboardList, tone: 'warning' },
  restock: { title: 'Cuentas en espera de reposición', short: 'Reponer acceso', url: '/admin-access/subscriptions', icon: CalendarClock, tone: 'danger' },
  gaming: { title: 'Recargas gaming por despachar', short: 'Despachar recarga', url: '/admin-access/gaming-orders', icon: Gamepad2, tone: 'info' },
} satisfies Record<string, { title: string; short: string; url: string; icon: LucideIcon; tone: string }>;

const priorityQueues = {
  ...queues,
  credentials: { ...queues.restock, short: 'Entregar credenciales', tone: 'info' },
};
const dateFormat = new Intl.DateTimeFormat('es-VE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Caracas' });

function priorityLink(item: SupportPriority) {
  const params = new URLSearchParams({ focus: item.id });
  if (item.kind === 'restock') params.set('status', 'esperando_reposicion');
  if (item.kind === 'credentials') params.set('status', 'procesando_credenciales');
  return priorityQueues[item.kind].url + '?' + params;
}

export function SupportOverview({ workspace, allowed }: { workspace: UseQueryResult<SupportWorkspace>; allowed: ReadonlySet<string> }) {
  const canOpen = (url: string) => allowed.has(url.slice('/admin-access/'.length));
  const priority = workspace.data?.priority.filter((item) => canOpen(priorityQueues[item.kind].url)) ?? [];
  const metrics = Object.entries(queues) as [keyof typeof queues, (typeof queues)[keyof typeof queues]][];
  return (
    <div className="space-y-4">
      <section className="support-overview-metrics" aria-label="Pendientes de Soporte">
        {metrics.filter(([, metric]) => canOpen(metric.url)).map(([key, metric]) => {
          const count = workspace.data?.[key];
          const target = key === 'restock' ? metric.url + '?status=esperando_reposicion' : metric.url;
          return (
            <Link to={target} key={key} className="admin-card support-metric">
              <span className="support-record-icon" aria-hidden="true"><metric.icon className="h-4 w-4" /></span>
              <span className={'status-chip ' + (count ? metric.tone : 'neutral')}>{count === undefined ? '—' : count > 0 ? 'Pendiente' : 'Al día'}</span>
              <span className="kpi-value tabular-nums">{count ?? '—'}</span>
              <span className="support-metric-label">{metric.title}</span>
            </Link>
          );
        })}
      </section>
      <section className="admin-table-card" aria-labelledby="support-priority-title">
        <div className="card-header gap-3">
          <div>
            <h3 id="support-priority-title" className="text-sm font-semibold">Prioridad de atención</h3>
            <p className="text-xs text-slate-400">Solicitudes más antiguas primero</p>
          </div>
          <button type="button" className="admin-btn" disabled={workspace.isFetching} onClick={() => void workspace.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Actualizar
          </button>
        </div>
        {workspace.isPending && <p className="support-table-message" role="status">Cargando pendientes…</p>}
        {workspace.isError && <p className="support-table-message text-rose-300" role="alert">No se pudo actualizar la cola de atención.</p>}
        {workspace.data && priority.length === 0 && <p className="support-table-message text-slate-400">No hay solicitudes pendientes.</p>}
        {priority.length > 0 && (
          <ul className="support-priority-list">
            {priority.map((item) => {
              const queue = priorityQueues[item.kind];
              return (
                <li key={item.kind + item.id}>
                  <Link to={priorityLink(item)} className="support-priority-item">
                    <span className="support-record-icon" aria-hidden="true"><queue.icon className="h-4 w-4" /></span>
                    <span className="support-record-label flex-1">
                      <span className="block font-semibold">{item.title}</span>
                      <time className="support-record-summary" dateTime={item.since}>{dateFormat.format(new Date(item.since))}</time>
                    </span>
                    <span className={'status-chip ' + queue.tone}>{queue.short}</span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
