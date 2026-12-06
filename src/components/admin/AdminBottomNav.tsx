import { Home, BarChart3, CalendarClock, Gamepad2, Menu } from 'lucide-react';
import { NavLink } from '@/components/NavLink';
import { useSidebar } from '@/components/ui/sidebar';
import type { PanelBadges, SidebarNavItem } from '@/components/admin/AdminSidebar';

// Lo que más se usa en el día a día; el resto está en "Más" (el menú
// lateral completo). Antes "Pagos" llevaba a la configuración de métodos de
// pago aunque mostraba el contador de pagos por aprobar (que se revisan en
// Suscripciones).
export const adminBottomDestinations: SidebarNavItem[] = [
  { title: 'Inicio', url: '/admin-access/overview', icon: Home },
  { title: 'Suscripciones', url: '/admin-access/subscriptions', icon: CalendarClock, badgeKey: 'subscriptionsDueSoon' as const },
  { title: 'Gaming', url: '/admin-access/gaming-orders', icon: Gamepad2, badgeKey: 'gamingOrdersPending' as const },
  { title: 'Ventas', url: '/admin-access/sales', icon: BarChart3 },
];

export function AdminBottomNav({ destinations, pendingCounts }: {
  destinations: SidebarNavItem[];
  pendingCounts: PanelBadges;
}) {
  const { setOpenMobile } = useSidebar();

  return (
    <nav className="admin-bottom-nav" aria-label="Navegación rápida del panel">
      {destinations.map((item) => {
        const badgeCount = item.badgeKey ? pendingCounts[item.badgeKey] ?? 0 : 0;
        return (
          <NavLink key={item.url} to={item.url} activeClassName="active" end aria-description={badgeCount > 0 ? badgeCount + ' pendientes' : undefined}>
            <item.icon className="w-[18px] h-[18px]" />
            <span>{item.title}</span>
            {badgeCount > 0 && <span className="bn-badge" aria-hidden="true">{badgeCount > 99 ? '99+' : badgeCount}</span>}
          </NavLink>
        );
      })}
      <button type="button" onClick={() => setOpenMobile(true)}>
        <Menu className="w-[18px] h-[18px]" />
        <span>Más</span>
      </button>
    </nav>
  );
}
