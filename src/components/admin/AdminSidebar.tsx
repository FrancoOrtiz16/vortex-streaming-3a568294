import { useMemo } from 'react';
import { Users, BarChart3, CreditCard, DollarSign, LogOut, CalendarClock, Boxes, Tag, Settings, MessageSquareText, BadgePercent, Gamepad2, ClipboardList, Warehouse, Layers, Activity, ShoppingCart, Store, Ticket, Hash, Trophy, Home, ShieldCheck, Trash2, ExternalLink, X, type LucideIcon } from 'lucide-react';
import { NavLink } from '@/components/NavLink';
import { SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useAuth } from '@/hooks/useAuth';
import type { AdminPendingCounts } from '@/hooks/admin/useAdminPendingCounts';
import {
  Sidebar,
  SidebarContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  useSidebar,
} from '@/components/ui/sidebar';

type PendingCountKey = Exclude<keyof AdminPendingCounts, 'loading'> | 'supportOrders' | 'supportReceipts' | 'supportGaming';
export type PanelBadges = Partial<Record<PendingCountKey, number>>;

export interface SidebarNavItem {
  title: string;
  url: string;
  icon: LucideIcon;
  badgeKey?: PendingCountKey;
  /** True when the badge means "waiting on you" (amber). False/absent = informational (gray). */
  badgeRequiresAction?: boolean;
}

// Agrupado por uso: lo del día a día arriba, lo que se configura de vez en
// cuando abajo. "Métodos de pago" es la configuración de canales (los pagos
// por aprobar se revisan en Suscripciones).
export const sidebarSections: Array<{ label: string; items: SidebarNavItem[] }> = [
  {
    label: 'Día a día',
    items: [
      { title: 'Inicio', url: '/admin-access/overview', icon: Home },
      { title: 'Suscripciones', url: '/admin-access/subscriptions', icon: CalendarClock, badgeKey: 'subscriptionsDueSoon', badgeRequiresAction: true },
      { title: 'Pedidos gaming', url: '/admin-access/gaming-orders', icon: ClipboardList, badgeKey: 'gamingOrdersPending', badgeRequiresAction: true },
      { title: 'Usuarios', url: '/admin-access/users', icon: Users },
      { title: 'Referencias de compra', url: '/admin-access/purchase-references', icon: Hash },
    ],
  },
  {
    label: 'Negocio',
    items: [
      { title: 'Supervisión de Soporte', url: '/admin-access/support-supervision', icon: ShieldCheck },
      { title: 'Ventas', url: '/admin-access/sales', icon: BarChart3 },
      { title: 'Ranking de resellers', url: '/admin-access/reseller-ranking', icon: Trophy },
      { title: 'Carritos abandonados', url: '/admin-access/abandoned-carts', icon: ShoppingCart, badgeKey: 'abandonedCarts' },
      { title: 'Actividad', url: '/admin-access/activity', icon: Activity },
    ],
  },
  {
    label: 'Catálogo y precios',
    items: [
      { title: 'Inventario', url: '/admin-access/inventory', icon: Boxes },
      { title: 'Categorías', url: '/admin-access/categories', icon: Tag },
      { title: 'Stock', url: '/admin-access/stock', icon: Warehouse },
      { title: 'Stock de combos', url: '/admin-access/combo-stock', icon: Layers },
      { title: 'Proveedores', url: '/admin-access/providers', icon: Store, badgeKey: 'providerSubmissionsPending', badgeRequiresAction: true },
      { title: 'Costos de proveedor', url: '/admin-access/provider-costs', icon: DollarSign, badgeKey: 'inactiveProviderCosts' },
      { title: 'Precios de resellers', url: '/admin-access/reseller-pricing', icon: BadgePercent },
    ],
  },
  {
    label: 'Gaming',
    items: [
      { title: 'Catálogo gaming', url: '/admin-access/gaming-inventory', icon: Gamepad2 },
      { title: 'Costos gaming', url: '/admin-access/gaming-provider-costs', icon: DollarSign },
      { title: 'Precios gaming', url: '/admin-access/gaming-reseller-pricing', icon: BadgePercent },
    ],
  },
  {
    label: 'Marketing',
    items: [
      { title: 'Promociones', url: '/admin-access/bundle-promotions', icon: BadgePercent },
      { title: 'Códigos promocionales', url: '/admin-access/promo-codes', icon: Ticket },
      { title: 'Comentarios', url: '/admin-access/reviews', icon: MessageSquareText, badgeKey: 'pendingReviews' },
    ],
  },
  {
    label: 'Sistema',
    items: [
      { title: 'Métodos de pago', url: '/admin-access/payments', icon: CreditCard },
      { title: 'Ajustes', url: '/admin-access/settings', icon: Settings },
      { title: 'Papelera', url: '/admin-access/deleted-records', icon: Trash2 },
    ],
  },
];

interface AdminSidebarProps {
  onSignOut: () => void;
  sections: typeof sidebarSections;
  role: 'admin' | 'support';
  pendingCounts: PanelBadges;
}

import './admin.css';

export function AdminSidebar({ onSignOut, sections, role, pendingCounts }: AdminSidebarProps) {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const { user } = useAuth();
  const collapsed = state === 'collapsed' && !isMobile;
  const roleLabel = role === 'admin' ? 'Administrador' : 'Soporte';

  const userName = useMemo(() => {
    const displayName = user?.user_metadata?.full_name || user?.user_metadata?.name;
    if (displayName) return displayName;
    if (user?.email) return user.email.split('@')[0];
    return roleLabel;
  }, [user, roleLabel]);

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
      {/* Contenedor con la clase del panel: en celular el menú se abre en un
          panel aparte (Sheet) y sin esto el pie quedaba sin fondo ni estilos,
          flotando sobre la página. */}
      <div className="admin-sidebar admin-sidebar-shell">
      {isMobile && <>
        <SheetTitle className="sr-only">Menú del panel</SheetTitle>
        <SheetDescription className="sr-only">Secciones disponibles para {roleLabel.toLowerCase()}.</SheetDescription>
      </>}
      <SidebarContent className="admin-sidebar">
        <div className="logo">
          <div className="logo-icon">
            <img src="/apple-touch-icon.png?v=2" alt="Vortex Streaming" />
          </div>
          {!collapsed && (
            <div>
              <div className="title">Vortex</div>
              <div className="label">{role === 'admin' ? 'Admin' : roleLabel}</div>
            </div>
          )}
          {isMobile && (
            <button type="button" onClick={() => setOpenMobile(false)} className="sidebar-close" aria-label="Cerrar menú">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav className="groups" aria-label="Secciones del panel">
          {sections.map((section, index) => (
            <div key={section.label} className={index > 0 ? 'pt-4' : 'pt-3'}>
              {!collapsed && <div className="group-label">{section.label}</div>}
              <SidebarMenu className="space-y-1 px-1">
                {section.items.map((item) => {
                  const badgeCount = item.badgeKey ? pendingCounts[item.badgeKey] ?? 0 : 0;
                  const badgeClass = `nav-item-badge${item.badgeRequiresAction ? ' rq' : ''}${collapsed ? ' rail' : ''}`;
                  return (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton asChild>
                        <NavLink
                          to={item.url}
                          aria-label={item.title}
                          aria-description={badgeCount > 0 ? badgeCount + ' pendientes' : undefined}
                          end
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
                          {badgeCount > 0 && <span className={badgeClass} aria-hidden="true">{badgeCount > 99 ? '99+' : badgeCount}</span>}
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
              {index < sections.length - 1 && <div className="group-sep" />}
            </div>
          ))}
        </nav>
      </SidebarContent>

      <SidebarFooter className="footer">
        <div className="footer-user">
          <div className="avatar">{initials}</div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="username">{userName}</div>
              <div className="role">{roleLabel}</div>
            </div>
          )}
        </div>
        <div className={collapsed ? 'footer-actions col' : 'footer-actions'}>
          <a href="/" className="footer-btn" title="Ver la tienda">
            <ExternalLink className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Ver tienda</span>}
          </a>
          <button type="button" onClick={onSignOut} className="footer-btn danger" title="Cerrar sesión">
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Cerrar sesión</span>}
          </button>
        </div>
      </SidebarFooter>
      </div>
    </Sidebar>
  );
}
