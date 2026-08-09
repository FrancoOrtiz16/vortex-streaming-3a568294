import { MetricTile } from './MetricTile';

interface SubscriptionKpiCardsProps {
  activeSubscriptionsCount: number;
  pendingCount: number;
  dueSoonCount: number;
  uniqueServicesCount: number;
}

export function SubscriptionKpiCards({
  activeSubscriptionsCount,
  pendingCount,
  dueSoonCount,
  uniqueServicesCount,
}: SubscriptionKpiCardsProps) {
  return (
    <div className="kpis">
      <MetricTile label="Suscripciones totales" value={activeSubscriptionsCount} />
      <MetricTile label="Confirmaciones pendientes" value={pendingCount} color="var(--admin-green)" />
      <MetricTile label="Vencen en 7 días" value={dueSoonCount} color="var(--admin-amber)" critical />
      <MetricTile label="Servicios distintos" value={uniqueServicesCount} color="var(--admin-purple)" />
    </div>
  );
}
