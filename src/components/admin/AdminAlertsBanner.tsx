import { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { AdminPendingCounts } from '@/hooks/admin/useAdminPendingCounts';

interface AdminAlertsBannerProps {
  counts: AdminPendingCounts;
}

const DISMISS_KEY = 'vortex_admin_alerts_dismissed_v1';

export function AdminAlertsBanner({ counts }: AdminAlertsBannerProps) {
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem(DISMISS_KEY) === '1');

  if (counts.loading) return null;

  const items = [
    counts.paymentsToApprove > 0 && {
      text: `${counts.paymentsToApprove} pago${counts.paymentsToApprove === 1 ? '' : 's'} por aprobar`,
      action: 'Revisar',
      to: '/admin-access/subscriptions',
    },
    counts.subscriptionsDueSoon > 0 && {
      text: `${counts.subscriptionsDueSoon} suscripcion${counts.subscriptionsDueSoon === 1 ? '' : 'es'} vencen en 7 días`,
      action: 'Ver lista',
      to: '/admin-access/subscriptions',
    },
    counts.gamingOrdersPending > 0 && {
      text: `${counts.gamingOrdersPending} recarga${counts.gamingOrdersPending === 1 ? '' : 's'} gaming pendiente${counts.gamingOrdersPending === 1 ? '' : 's'}`,
      action: 'Procesar',
      to: '/admin-access/gaming-orders',
    },
  ].filter((item): item is { text: string; action: string; to: string } => Boolean(item));

  if (dismissed || items.length === 0) return null;

  const handleDismiss = () => {
    sessionStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  };

  return (
    <div className="flex items-center gap-2.5 px-3 py-2 sm:px-4 sm:py-2.5 bg-[#2a1c05] border-b border-[rgba(245,158,11,0.35)] text-xs sm:text-sm text-amber-100">
      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {items.map((item, i) => (
          <span key={item.text} className="flex items-center gap-1.5 whitespace-nowrap">
            {i > 0 && <span className="text-amber-400/40 hidden sm:inline">•</span>}
            <span className="text-amber-100/90">{item.text}</span>
            <button
              type="button"
              onClick={() => navigate(item.to)}
              className="text-amber-400 font-medium hover:underline"
            >
              {item.action}
            </button>
          </span>
        ))}
      </div>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Cerrar"
        className="p-1.5 rounded-md text-amber-100/50 hover:text-amber-100 hover:bg-white/10 shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
