import { Link } from 'react-router-dom';
import { getServiceStyles } from '@/lib/serviceStyles';

interface RecentSubscription {
  id: string;
  service_name: string;
  user_id: string;
  created_at: string;
  status: string;
  service_id?: string | null;
  discount_percentage?: number | null;
  promo_code_id?: string | null;
}

interface RecentSubscriptionsTableProps {
  subscriptions: RecentSubscription[];
  profileMap: Map<string, string>;
  getSubscriptionValue: (subscription: RecentSubscription) => number;
  getProviderCost: (subscription: RecentSubscription) => number | null;
  /** promo_code_id → código (para mostrar qué código promocional se usó, si aplica). */
  promoCodeTextById?: Record<string, string>;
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
  profileMap,
  getSubscriptionValue,
  getProviderCost,
  promoCodeTextById,
}: RecentSubscriptionsTableProps) {
  // Computadora: tabla con columnas; celular: filas compactas.
  const cols = 'md:grid md:grid-cols-[minmax(180px,1.6fr)_minmax(120px,1fr)_110px_90px_110px] md:items-center md:gap-3';
  return (
    <div className="rounded-[18px] border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12] p-4 sm:px-[18px]">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-[15px] font-semibold">Ventas recientes</h3>
          <p className="mt-0.5 text-[11px] text-[#647086]">Últimas {subscriptions.length} operaciones aprobadas</p>
        </div>
        <Link to="/admin-access/subscriptions" className="flex-shrink-0 text-[12px] font-semibold text-[#5aaeff] hover:underline">
          Ver todas
        </Link>
      </div>
      {subscriptions.length === 0 ? (
        <p className="py-2 text-[13px] text-[#98a1b3]">Sin ventas recientes</p>
      ) : (
        <>
          <div className={`hidden border-b border-[#1c2230] pb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#647086] ${cols}`}>
            <span>Servicio</span>
            <span>Cliente</span>
            <span>Fecha</span>
            <span className="text-right">Precio</span>
            <span className="text-right">Ganancia</span>
          </div>
          {subscriptions.map((subscription) => {
            const price = getSubscriptionValue(subscription);
            const cost = getProviderCost(subscription);
            const profit = cost !== null ? price - cost : null;
            const clientName = profileMap.get(subscription.user_id)
              || subscription.user_id.slice(0, 8).toUpperCase();
            const style = getServiceStyles(subscription.service_name);
            const promoText = subscription.promo_code_id ? promoCodeTextById?.[subscription.promo_code_id] : undefined;

            return (
              <div
                key={subscription.id}
                className={`flex items-center gap-2.5 border-t border-[#1c2230] py-2.5 first:border-t-0 md:first:border-t-0 ${cols}`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <div
                    className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] text-[11px] font-semibold"
                    style={{ background: style.background, color: style.accent, border: `0.5px solid ${style.border}` }}
                  >
                    {getInitials(subscription.service_name)}
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[13px] font-semibold text-white">
                      <span className="truncate">{subscription.service_name}</span>
                      {subscription.promo_code_id && (
                        <span
                          title={promoText ? `Código: ${promoText}` : undefined}
                          className="shrink-0 rounded-full border border-fuchsia-400/30 bg-fuchsia-500/15 px-1.5 py-[1px] text-[9px] font-semibold uppercase text-fuchsia-200"
                        >
                          {promoText ?? 'Promo'}{typeof subscription.discount_percentage === 'number' ? ` ${subscription.discount_percentage}%` : ''}
                        </span>
                      )}
                    </p>
                    <p className="truncate text-[11px] text-[#98a1b3] md:hidden">
                      {clientName} · {formatRelativeTime(subscription.created_at)}
                    </p>
                  </div>
                </div>
                <span className="hidden truncate text-[13px] text-[#c9d1de] md:block">{clientName}</span>
                <span className="hidden text-[12px] text-[#98a1b3] md:block">{formatRelativeTime(subscription.created_at)}</span>
                <div className="flex-shrink-0 text-right md:contents">
                  <p className="tnum text-[13px] font-semibold text-white md:text-right">${price.toFixed(2)}</p>
                  {profit !== null ? (
                    <p className="tnum mt-0.5 text-[11px] font-semibold text-emerald-400 md:mt-0 md:text-right md:text-[13px]">
                      <span className="md:hidden">+</span>${profit.toFixed(2)}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-[#647086] md:mt-0 md:text-right">Sin clasificar</p>
                  )}
                </div>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
