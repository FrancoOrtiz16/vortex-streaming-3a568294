interface RecentSubscription {
  id: string;
  service_name: string;
  user_id: string;
  created_at: string;
  status: string;
}

interface RecentSubscriptionsTableProps {
  subscriptions: RecentSubscription[];
  servicePrices: Record<string, number>;
  profileMap: Map<string, string>;
}

export function RecentSubscriptionsTable({
  subscriptions,
  servicePrices,
  profileMap,
}: RecentSubscriptionsTableProps) {
  return (
    <div className="admin-card p-3 sm:p-4">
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
            {subscriptions.map((subscription) => {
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
    </div>
  );
}
