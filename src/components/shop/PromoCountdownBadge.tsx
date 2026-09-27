import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

interface PromoCountdownBadgeProps {
  /** Fin de la rebaja (services.promo_ends_at, ISO). */
  endsAt: string | null;
  /** Porcentaje de rebaja a mostrar; 0 = solo "REBAJA". */
  discountPercent: number;
  className?: string;
}

/** "2d 5h", "5h 12m", "12m", "<1m". */
const formatRemaining = (ms: number) => {
  const totalMinutes = Math.floor(ms / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return '<1m';
};

/**
 * Distintivo de las rebajas por tiempo limitado (service_price_promotions):
 * reloj + "REBAJA -X%" + cuenta regresiva. Se oculta solo al llegar a cero
 * (el precio lo restaura la base; el catálogo se refresca por Realtime).
 */
export function PromoCountdownBadge({ endsAt, discountPercent, className = '' }: PromoCountdownBadgeProps) {
  const endTime = endsAt ? new Date(endsAt).getTime() : NaN;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (Number.isNaN(endTime)) return;
    // Por debajo de una hora se muestran minutos: refresco cada 30 s alcanza.
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [endTime]);

  const remaining = endTime - now;
  if (!Number.isNaN(endTime) && remaining <= 0) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 px-2 py-0.5 sm:px-2.5 sm:py-1 text-[0.625rem] sm:text-[10px] font-bold uppercase tracking-wider text-white shadow-lg shadow-emerald-500/30 ${className}`}
      title={endsAt ? 'Rebaja por tiempo limitado' : undefined}
    >
      <Clock className="h-3 w-3 animate-pulse" aria-hidden="true" />
      <span>Rebaja{discountPercent > 0 ? ` -${discountPercent}%` : ''}</span>
      {!Number.isNaN(endTime) && (
        <span className="font-semibold normal-case tracking-normal opacity-90">· {formatRemaining(remaining)}</span>
      )}
    </span>
  );
}

export default PromoCountdownBadge;
