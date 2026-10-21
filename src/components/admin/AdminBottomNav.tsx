import { Home, BarChart3, CalendarClock, CreditCard, Gamepad2 } from 'lucide-react';
import { NavLink } from '@/components/NavLink';
import { useAdminPendingCounts } from '@/hooks/admin/useAdminPendingCounts';

const DESTINATIONS = [
  { title: 'Inicio', url: '/admin-access/overview', icon: Home },
  { title: 'Ventas', url: '/admin-access/sales', icon: BarChart3 },
  { title: 'Suscripciones', url: '/admin-access/subscriptions', icon: CalendarClock, badgeKey: 'subscriptionsDueSoon' as const },
  { title: 'Pagos', url: '/admin-access/payments', icon: CreditCard, badgeKey: 'paymentsToApprove' as const },
  { title: 'Gaming', url: '/admin-access/gaming-orders', icon: Gamepad2, badgeKey: 'gamingOrdersPending' as const },
];

export function AdminBottomNav() {
  const pendingCounts = useAdminPendingCounts();

  return (
    <nav className="admin-bottom-nav">
      {DESTINATIONS.map((item) => {
        const badgeCount = item.badgeKey ? pendingCounts[item.badgeKey] : 0;
        return (
          <NavLink key={item.url} to={item.url} activeClassName="active">
            <item.icon className="w-[18px] h-[18px]" />
            <span>{item.title}</span>
            {badgeCount > 0 && <span className="bn-badge">{badgeCount}</span>}
          </NavLink>
        );
      })}
    </nav>
  );
}
