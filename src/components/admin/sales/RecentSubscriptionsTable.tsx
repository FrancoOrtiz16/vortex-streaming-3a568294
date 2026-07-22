interface RecentSubscription {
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
  }

  const AVATAR_PALETTE = [
    { bg: 'rgba(59,130,246,0.15)', text: '#7fa8f0' },
    { bg: 'rgba(16,185,129,0.15)', text: '#7fd9b0' },
    { bg: 'rgba(217,119,6,0.15)', text: '#f0b355' },
    { bg: 'rgba(139,92,246,0.15)', text: '#b39cf5' },
    { bg: 'rgba(236,72,153,0.15)', text: '#f088bb' },
  ];

  function getAvatarStyle(name: string) {
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
  }

  function getInitials(name: string) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'VX';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  export function RecentSubscriptionsTable({
    subscriptions,
    servicePrices,
    profileMap,
    resellerPriceMap,
  }: RecentSubscriptionsTableProps) {
    const statusStyle = (status: string) => {
      if (status === 'active') return { bg: 'rgba(52,211,153,0.12)', text: '#6ee7b7' };
      if (status === 'pending' || status === 'pending_approval') return { bg: 'rgba(245,158,11,0.12)', text: '#fbbf24' };
      return { bg: 'rgba(255,255,255,0.06)', text: 'rgba(255,255,255,0.5)' };
    };

    return (
      <div className="rounded-2xl bg-[#101216] border border-white/[0.04] p-3 sm:p-4">
        <h3 className="font-display font-semibold text-sm mb-3 sm:mb-4">Suscripciones recientes</h3>
        <div className="space-y-1">
          {subscriptions.map((subscription) => {
            const resellerKey = subscription.service_id
              ? `${subscription.user_id}::${subscription.service_id}`
              : null;
            const resellerPrice = resellerKey ? resellerPriceMap[resellerKey] : undefined;
            const isResellerPrice = resellerPrice !== undefined;
            const price = isResellerPrice
              ? resellerPrice
              : servicePrices[subscription.service_name.toLowerCase()] || 0;
            const clientName = profileMap.get(subscription.user_id)
              || subscription.user_id.slice(0, 8).toUpperCase();
            const statusLabel =
              subscription.status === 'pending_approval' ? 'Pendiente' : subscription.status;
            const avatar = getAvatarStyle(subscription.service_name);
            const status = statusStyle(subscription.status);

            return (
              <div
                key={subscription.id}
                className="flex items-center gap-2.5 py-2.5 border-t border-white/[0.05] first:border-t-0"
              >
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-medium flex-shrink-0"
                  style={{ backgroundColor: avatar.bg, color: avatar.text }}
                >
                  {getInitials(subscription.service_name)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-white truncate">{subscription.service_name}</p>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-[11px] text-muted-foreground truncate">{clientName}</p>
                    {isResellerPrice && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-300 flex-shrink-0">
                        Reseller
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-xs font-medium text-[#7fa8f0] flex-shrink-0">${price.toFixed(2)}</span>
                <span
                  className="text-[10px] px-2 py-1 rounded-full flex-shrink-0"
                  style={{ backgroundColor: status.bg, color: status.text }}
                >
                  {statusLabel}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
