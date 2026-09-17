import { Clock } from 'lucide-react';
import { useBusinessHours } from '@/hooks/useBusinessHours';

interface BusinessHoursNoticeProps {
  className?: string;
}

/**
 * Aviso no bloqueante: cuando la tienda está fuera de su horario de atención,
 * le explica al cliente que puede comprar igual y cuándo se procesará.
 */
export function BusinessHoursNotice({ className = '' }: BusinessHoursNoticeProps) {
  const { isClosed, openLabel, closeLabel } = useBusinessHours();

  if (!isClosed) return null;

  return (
    <div
      role="status"
      className={`rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2.5 text-xs text-amber-200/90 ${className}`}
    >
      <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
      <p className="leading-relaxed">
        Estamos fuera de nuestro horario de atención ({openLabel} – {closeLabel}). Puedes completar tu compra
        ahora mismo; la procesamos apenas volvamos, lo más probable es que sea el día siguiente.
      </p>
    </div>
  );
}

export default BusinessHoursNotice;
