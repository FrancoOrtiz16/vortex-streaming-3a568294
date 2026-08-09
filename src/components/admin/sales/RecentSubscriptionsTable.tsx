import { Link } from 'react-router-dom';
import { getServiceStyles } from '@/lib/serviceStyles';

interface RecentSubscription {
  id: string;
  service_name: string;
  user_id: string;
  created_at: string;
  status: string;
  service_id?: string | null;
}

interface RecentSubscriptionsTableProps {
  subscriptions: RecentSubscription[];
  servicePrices: Record<string, number>;
  profileMap: Map<string, string>;
  resellerPriceMap: Record<string, number>;
  getProviderCost?: (subscription: RecentSubscription) => number;
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'VX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatRelativeTime(dateStr: string) {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `hace ${days} d`;
  const months = Math.floor(days / 30);
  return `hace ${months} mes${months === 1 ? '' : 'es'}`;
}

export function RecentSubscriptionsTable({
  subscriptions,
  servicePrices,
  profileMap,
  resellerPriceMap,
  getProviderCost,
}: RecentSubscriptionsTableProps) {
  return (
    <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4">
      <div className="flex items-start justify-between gap-3 mb-3 sm:mb-4">
        <div>
          <h3 className="font-display font-semibold text-sm">Ventas recientes</h3>
          <p className="text-[11px] text-muted-foreground/60 mt-0.5">Últimas {subscriptions.length} operaciones aprobadas</p>
        </div>
        <Link to="/admin-access/subscriptions" className="text-[12px] text-primary hover:underline flex-shrink-0">
          Ver todas
        </Link>
      </div>
      <div className="space-y-1">
        {subscriptions.length === 0 && (
          <p className="text-[13px] text-muted-foreground/60 py-2">Sin ventas recientes</p>
        )}
        {subscriptions.map((subscription) => {
          const resellerKey = subscription.service_id
            ? `${subscription.user_id}::${subscription.service_id}`
            : null;
          const resellerPrice = resellerKey ? resellerPriceMap[resellerKey] : undefined;
          const price = resellerPrice !== undefined
            ? resellerPrice
            : servicePrices[subscription.service_name.toLowerCase()] || 0;
          const cost = getProviderCost ? getProviderCost(subscription) : 0;
          const profit = price - cost;
          const clientName = profileMap.get(subscription.user_id)
            || subscription.user_id.slice(0, 8).toUpperCase();
          const style = getServiceStyles(subscription.service_name);

          return (
            <div
              key={subscription.id}
              className="flex items-center gap-2.5 py-2.5 border-t border-white/[0.05] first:border-t-0"
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[11px] font-semibold flex-shrink-0"
                style={{ background: style.background, color: style.accent, border: `0.5px solid ${style.border}` }}
              >
                {getInitials(subscription.service_name)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-white font-medium truncate">{subscription.service_name}</p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {clientName} · {formatRelativeTime(subscription.created_at)}
                </p>
              </div>
              <div className="flex-shrink-0 text-right">
                <p className="text-xs font-medium text-[#7fa8f0]">${price.toFixed(2)}</p>
                {getProviderCost && (
                  <p className="text-[10px] text-emerald-400/70 mt-0.5">ganancia ${profit.toFixed(2)}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
