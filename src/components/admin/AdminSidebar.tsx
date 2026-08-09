import { useMemo } from 'react';
import { Users, BarChart3, CreditCard, DollarSign, LogOut, Shield, CalendarClock, Boxes, Tag, Settings, MessageSquareText, BadgePercent, Gamepad2, ClipboardList, type LucideIcon } from 'lucide-react';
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
  color: string;
  badgeKey?: PendingCountKey;
}

const sidebarSections: Array<{ label: string; items: SidebarNavItem[] }> = [
  {
    label: 'General',
    items: [
      { title: 'Ventas', url: '/admin-access/sales', icon: BarChart3, color: '#3B82F6' },
      { title: 'Suscripciones', url: '/admin-access/subscriptions', icon: CalendarClock, color: '#8B5CF6', badgeKey: 'subscriptionsDueSoon' },
      { title: 'Usuarios', url: '/admin-access/users', icon: Users, color: '#06B6D4' },
      { title: 'Comentarios', url: '/admin-access/reviews', icon: MessageSquareText, color: '#6366F1', badgeKey: 'pendingReviews' },
    ],
  },
  {
    label: 'Catálogo',
    items: [
      { title: 'Inventario', url: '/admin-access/inventory', icon: Boxes, color: '#8B5CF6' },
      { title: 'Categorías', url: '/admin-access/categories', icon: Tag, color: '#22C55E' },
      { title: 'Costos de Proveedor', url: '/admin-access/provider-costs', icon: DollarSign, color: '#F59E0B', badgeKey: 'inactiveProviderCosts' },
      { title: 'Precios de Revendedores', url: '/admin-access/reseller-pricing', icon: BadgePercent, color: '#EC4899' },
      { title: 'Pagos', url: '/admin-access/payments', icon: CreditCard, color: '#3B82F6', badgeKey: 'paymentsToApprove' },
    ],
  },
  {
    label: 'Gaming',
    items: [
      { title: 'Catálogo Gaming', url: '/admin-access/gaming-inventory', icon: Gamepad2, color: '#8B5CF6' },
      { title: 'Pedidos Gaming', url: '/admin-access/gaming-orders', icon: ClipboardList, color: '#F59E0B', badgeKey: 'gamingOrdersPending' },
      { title: 'Costos Gaming', url: '/admin-access/gaming-provider-costs', icon: DollarSign, color: '#22C55E' },
      { title: 'Precios Gaming', url: '/admin-access/gaming-reseller-pricing', icon: BadgePercent, color: '#EC4899' },
    ],
  },
  {
    label: 'Sistema',
    items: [{ title: 'Ajustes', url: '/admin-access/settings', icon: Settings, color: 'rgba(255,255,255,0.5)' }],
  },
];

function hexToRgba(color: string, alpha: number) {
  if (color.startsWith('rgba') || color.startsWith('rgb')) return color;
  const hex = color.replace('#', '');
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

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
                          <item.icon className="w-4 h-4 shrink-0" style={{ color: item.color }} />
                          {!collapsed && <span className="flex-1 min-w-0 truncate">{item.title}</span>}
                          {!collapsed && badgeCount > 0 && (
                            <span
                              className="nav-item-badge"
                              style={{ background: hexToRgba(item.color, 0.18), color: item.color }}
                            >
                              {badgeCount}
                            </span>
                          )}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="avatar">{initials}</div>
          {!collapsed && (
            <div>
              <div className="username">{userName}</div>
            </div>
          )}
        </div>
        {!collapsed && (
          <button type="button" onClick={onSignOut} className="admin-btn" style={{ width: '100%', marginTop: 8 }}>
            <LogOut className="w-4 h-4 inline-block" /> Cerrar Sesión
          </button>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
