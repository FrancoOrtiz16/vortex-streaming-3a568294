import { useMemo } from 'react';
import { Users, BarChart3, CreditCard, LogOut, Shield, CalendarClock, Boxes, Settings } from 'lucide-react';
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
    ],
  },
  {
    label: 'Catálogo',
    items: [
      { title: 'Inventario', url: '/admin-access/inventory', icon: Boxes },
      { title: 'Pagos', url: '/admin-access/payments', icon: CreditCard },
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

export function AdminSidebar({ onSignOut }: AdminSidebarProps) {
  const { state } = useSidebar();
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
    <Sidebar collapsible="icon" className="border-r border-white/10 bg-[#07070f] text-white">
      <SidebarContent className="bg-[#07070f] text-white">
        <div className="px-3 py-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#1a6fff]" />
            {!collapsed && <span className="text-sm font-semibold tracking-tight">Vortex Admin</span>}
          </div>
        </div>

        {sidebarSections.map((section, index) => (
          <div key={section.label} className={index > 0 ? 'pt-4' : 'pt-3'}>
            {!collapsed && (
              <div className="px-3 mb-2 text-[11px] uppercase tracking-[0.32em] text-white/40">
                {section.label}
              </div>
            )}
            <SidebarMenu className="space-y-1 px-1">
              {section.items.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild>
                    <NavLink
                      to={item.url}
                      className="flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] text-white/50 transition-colors"
                      activeClassName="bg-[rgba(26,111,255,0.15)] text-[#1a6fff] font-semibold"
                    >
                      <item.icon className="w-4 h-4 shrink-0" />
                      {!collapsed && <span>{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
            {index < sidebarSections.length - 1 && (
              <SidebarSeparator className="mx-3 my-3 h-[0.5px] bg-white/7" />
            )}
          </div>
        ))}
      </SidebarContent>

      <SidebarFooter className="border-t border-white/10 bg-[#07070f] p-4">
        <div className="flex items-center gap-3 rounded-full border border-white/10 bg-white/5 px-3 py-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-background-info)] text-sm font-semibold text-white">
            {initials}
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-sm font-medium text-white truncate">{userName}</p>
              <p className="text-xs text-white/50">Administrador</p>
            </div>
          )}
        </div>
        {!collapsed && (
          <button
            type="button"
            onClick={onSignOut}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10 transition"
          >
            <LogOut className="w-4 h-4" />
            Cerrar Sesión
          </button>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
