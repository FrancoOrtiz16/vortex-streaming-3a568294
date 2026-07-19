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
      <div className="rounded-3xl border border-[#3B82F6] bg-[linear-gradient(135deg,#0f1f3a,#14284a)] p-3 sm:p-4">
        <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-[#7cb3ff] mb-2 sm:mb-3">Suscripciones totales</p>
        <p className="text-xl sm:text-2xl font-bold text-[#60A5FA]">{activeSubscriptionsCount}</p>
      </div>
      <div className="rounded-3xl border border-[#22C55E] bg-[linear-gradient(135deg,#0f2a1a,#133620)] p-3 sm:p-4">
        <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-[#86e0a8] mb-2 sm:mb-3">Pendientes</p>
        <p className="text-xl sm:text-2xl font-bold text-[#4ADE80]">{pendingCount}</p>
      </div>
      <div className="rounded-3xl border border-[#F59E0B] bg-[linear-gradient(135deg,#332411,#3d2b12)] p-3 sm:p-4">
        <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-[#f0c37a] mb-2 sm:mb-3">Vencen en 7 días</p>
        <p className="text-xl sm:text-2xl font-bold text-[#FBBF24]">{dueSoonCount}</p>
      </div>
      <div className="rounded-3xl border border-[#8B5CF6] bg-[linear-gradient(135deg,#241536,#2c1a42)] p-3 sm:p-4">
        <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.3em] text-[#c4a8f0] mb-2 sm:mb-3">Servicios distintos</p>
        <p className="text-xl sm:text-2xl font-bold text-[#A78BFA]">{uniqueServicesCount}</p>
      </div>
    </div>
  );
}
