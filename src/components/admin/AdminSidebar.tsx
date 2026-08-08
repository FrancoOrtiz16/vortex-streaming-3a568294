import { useMemo } from 'react';
import { Users, BarChart3, CreditCard, DollarSign, LogOut, Shield, CalendarClock, Boxes, Tag, Settings, MessageSquareText, BadgePercent, Gamepad2, ClipboardList } from 'lucide-react';
import { NavLink } from '@/components/NavLink';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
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

const sidebarSections = [
  {
    label: 'General',
    items: [
      { title: 'Ventas', url: '/admin-access/sales', icon: BarChart3 },
      { title: 'Suscripciones', url: '/admin-access/subscriptions', icon: CalendarClock },
      { title: 'Usuarios', url: '/admin-access/users', icon: Users },
      { title: 'Comentarios', url: '/admin-access/reviews', icon: MessageSquareText },
    ],
  },
  {
    label: 'Catálogo',
    items: [
      { title: 'Inventario', url: '/admin-access/inventory', icon: Boxes },
      { title: 'Categorías', url: '/admin-access/categories', icon: Tag },
      { title: 'Costos de Proveedor', url: '/admin-access/provider-costs', icon: DollarSign },
      { title: 'Precios de Revendedores', url: '/admin-access/reseller-pricing', icon: BadgePercent },
      { title: 'Pagos', url: '/admin-access/payments', icon: CreditCard },
    ],
  },
  {
    label: 'Recargas Gaming',
    items: [
      { title: 'Catálogo Gaming', url: '/admin-access/gaming-inventory', icon: Gamepad2 },
      { title: 'Pedidos Gaming', url: '/admin-access/gaming-orders', icon: ClipboardList },
      { title: 'Costos Proveedor Gaming', url: '/admin-access/gaming-provider-costs', icon: DollarSign },
      { title: 'Precios Revendedores Gaming', url: '/admin-access/gaming-reseller-pricing', icon: BadgePercent },
    ],
  },
  {
    label: 'Sistema',
    items: [{ title: 'Ajustes', url: '/admin-access/settings', icon: Settings }],
  },
];

interface AdminSidebarProps {
  onSignOut: () => void;
}

import './admin.css';

export function AdminSidebar({ onSignOut }: AdminSidebarProps) {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const { user } = useAuth();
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
                {section.items.map((item) => (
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
                        {!collapsed && <span>{item.title}</span>}
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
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
