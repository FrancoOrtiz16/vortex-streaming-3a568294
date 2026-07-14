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
    <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
        <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Suscripciones totales</p>
        <p className="text-xl sm:text-2xl font-bold text-white">{activeSubscriptionsCount}</p>
      </div>
      <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
        <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Pendientes</p>
        <p className="text-xl sm:text-2xl font-bold text-white">{pendingCount}</p>
      </div>
      <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
        <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Vencen en 7 días</p>
        <p className="text-xl sm:text-2xl font-bold text-white">{dueSoonCount}</p>
      </div>
      <div className="rounded-3xl border border-[var(--color-border-tertiary)] bg-[var(--color-background-secondary)] p-3 sm:p-4">
        <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-muted-foreground mb-2 sm:mb-3">Servicios distintos</p>
        <p className="text-xl sm:text-2xl font-bold text-white">{uniqueServicesCount}</p>
      </div>
    </div>
  );
}
