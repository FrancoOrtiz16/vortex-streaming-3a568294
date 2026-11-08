import { useMemo } from 'react';
import { Users, BarChart3, CreditCard, DollarSign, LogOut, Shield, CalendarClock, Boxes, Tag, Settings, MessageSquareText, BadgePercent, Gamepad2, ClipboardList, Warehouse, Layers, Activity, ShoppingCart, Store, Ticket, Hash, Trophy, Home, Trash2, type LucideIcon } from 'lucide-react';
import { NavLink } from '@/components/NavLink';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useAdminPendingCounts, type AdminPendingCounts } from '@/hooks/admin/useAdminPendingCounts';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  SidebarFooter,
  useSidebar,
} from '@/components/ui/sidebar';

type PendingCountKey = Exclude<keyof AdminPendingCounts, 'loading'>;

interface SidebarNavItem {
  title: string;
  url: string;
  icon: LucideIcon;
  badgeKey?: PendingCountKey;
  /** True when the badge means "waiting on you" (amber). False/absent = informational (gray). */
  badgeRequiresAction?: boolean;
}

const sidebarSections: Array<{ label: string; items: SidebarNavItem[] }> = [
  {
    label: 'General',
    items: [
      { title: 'Inicio', url: '/admin-access/overview', icon: Home },
      { title: 'Ventas', url: '/admin-access/sales', icon: BarChart3 },
      { title: 'Ranking de Resellers', url: '/admin-access/reseller-ranking', icon: Trophy },
      { title: 'Suscripciones', url: '/admin-access/subscriptions', icon: CalendarClock, badgeKey: 'subscriptionsDueSoon', badgeRequiresAction: true },
      { title: 'Usuarios', url: '/admin-access/users', icon: Users },
      { title: 'Comentarios', url: '/admin-access/reviews', icon: MessageSquareText, badgeKey: 'pendingReviews' },
      { title: 'Códigos Promocionales', url: '/admin-access/promo-codes', icon: Ticket },
      { title: 'Promociones', url: '/admin-access/bundle-promotions', icon: BadgePercent },
    ],
  },
  {
    label: 'Catálogo',
    items: [
      { title: 'Inventario', url: '/admin-access/inventory', icon: Boxes },
      { title: 'Categorías', url: '/admin-access/categories', icon: Tag },
      { title: 'Proveedores', url: '/admin-access/providers', icon: Store },
      { title: 'Costos de Proveedor', url: '/admin-access/provider-costs', icon: DollarSign, badgeKey: 'inactiveProviderCosts' },
      { title: 'Stock', url: '/admin-access/stock', icon: Warehouse },
      { title: 'Stock de Combos', url: '/admin-access/combo-stock', icon: Layers },
      { title: 'Precios de Revendedores', url: '/admin-access/reseller-pricing', icon: BadgePercent },
      { title: 'Pagos', url: '/admin-access/payments', icon: CreditCard, badgeKey: 'paymentsToApprove', badgeRequiresAction: true },
    ],
  },
  {
    label: 'Analítica',
    items: [
      { title: 'Actividad', url: '/admin-access/activity', icon: Activity },
      { title: 'Carritos Abandonados', url: '/admin-access/abandoned-carts', icon: ShoppingCart, badgeKey: 'abandonedCarts' },
      { title: 'Referencias de Compra', url: '/admin-access/purchase-references', icon: Hash },
    ],
  },
  {
    label: 'Gaming',
    items: [
      { title: 'Catálogo Gaming', url: '/admin-access/gaming-inventory', icon: Gamepad2 },
      { title: 'Pedidos Gaming', url: '/admin-access/gaming-orders', icon: ClipboardList, badgeKey: 'gamingOrdersPending', badgeRequiresAction: true },
      { title: 'Costos Gaming', url: '/admin-access/gaming-provider-costs', icon: DollarSign },
      { title: 'Precios Gaming', url: '/admin-access/gaming-reseller-pricing', icon: BadgePercent },
    ],
  },
  {
    label: 'Sistema',
    items: [
      { title: 'Ajustes', url: '/admin-access/settings', icon: Settings },
      { title: 'Papelera', url: '/admin-access/deleted-records', icon: Trash2 },
    ],
  },
];

interface AdminSidebarProps {
  onSignOut: () => void;
}

import './admin.css';

export function AdminSidebar({ onSignOut }: AdminSidebarProps) {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const { user } = useAuth();
  const pendingCounts = useAdminPendingCounts();
  const collapsed = state === 'collapsed';
  const location = useLocation();

  const userName = useMemo(() => {
    const displayName = user?.user_metadata?.full_name || user?.user_metadata?.name;
    if (displayName) return displayName;
    if (user?.email) return user.email.split('@')[0];
    return 'Admin';
  }, [user]);

  const initials = useMemo(() => {
    return userName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('')
      .slice(0, 2);
  }, [userName]);

  return (
    <Sidebar collapsible="icon" className="admin-sidebar">
      <SidebarContent className="admin-sidebar">
        <div className="logo">
          <div className="logo-icon">
            <img src="/apple-touch-icon.png" alt="Vortex Streaming" />
          </div>
          {!collapsed && (
            <div>
              <div className="title">Vortex</div>
              <div className="label">Admin</div>
            </div>
          )}
        </div>

        <div className="groups">
          {sidebarSections.map((section, index) => (
            <div key={section.label} className={index > 0 ? 'pt-4' : 'pt-3'}>
              {!collapsed && <div className="group-label">{section.label}</div>}
              <SidebarMenu className="space-y-1 px-1">
                {section.items.map((item) => {
                  const badgeCount = item.badgeKey ? pendingCounts[item.badgeKey] : 0;
                  const badgeClass = `nav-item-badge${item.badgeRequiresAction ? ' rq' : ''}${collapsed ? ' rail' : ''}`;
                  return (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton asChild>
                        <NavLink
                          to={item.url}
                          className="nav-item"
                          activeClassName="active"
                          onClick={() => {
                            if (isMobile) {
                              setOpenMobile(false);
                            }
                          }}
                        >
                          <item.icon className="w-4 h-4 shrink-0" />
                          {!collapsed && <span className="flex-1 min-w-0 truncate">{item.title}</span>}
                          {badgeCount > 0 && <span className={badgeClass}>{badgeCount}</span>}
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
              {index < sidebarSections.length - 1 && <div className="group-sep" />}
            </div>
          ))}
        </div>
      </SidebarContent>

      <SidebarFooter className="footer">
        <div className="footer-user">
          <div className="avatar">{initials}</div>
          {!collapsed && <div className="username">{userName}</div>}
        </div>
        <button type="button" onClick={onSignOut} className="nav-item footer-logout">
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="flex-1 min-w-0 truncate">Cerrar Sesión</span>}
        </button>
      </SidebarFooter>
    </Sidebar>
  );
}
