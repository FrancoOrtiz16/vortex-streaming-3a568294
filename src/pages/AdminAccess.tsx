import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, Lock, AlertTriangle } from 'lucide-react';
import { useNavigate, useLocation, Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { AdminSidebar } from '@/components/admin/AdminSidebar';
import UserMenu from '@/components/UserMenu';
import { UsersSection } from '@/components/admin/UsersSection';
import { SalesSection } from '@/components/admin/SalesSection';
import { ProductsSection } from '@/components/admin/ProductsSection';
import { PaymentsSection } from '@/components/admin/PaymentsSection';
import AdminSubscriptionsNew from '@/components/admin/AdminSubscriptionsNew';
import { InventorySection } from '@/components/admin/InventorySection';
import { SettingsSection } from '@/components/admin/SettingsSection';
import { ErrorBoundary } from '@/components/ErrorBoundary';

const adminPageConfig: Record<string, { title: string; subtitle: string; primaryAction: string }> = {
  '/admin-access/users': { title: 'Usuarios', subtitle: 'Administrar cuentas y accesos', primaryAction: 'Nuevo usuario' },
  '/admin-access/inventory': { title: 'Inventario', subtitle: 'Gestionar servicios disponibles', primaryAction: 'Agregar servicio' },
  '/admin-access/subscriptions': { title: 'Suscripciones', subtitle: 'Controlar renovaciones y vencimientos', primaryAction: 'Nueva suscripción' },
  '/admin-access/sales': { title: 'Ventas', subtitle: 'Monitorizar ingresos y pedidos', primaryAction: 'Actualizar datos' },
  '/admin-access/payments': { title: 'Pagos', subtitle: 'Configurar canales de pago', primaryAction: 'Nuevo método' },
  '/admin-access/settings': { title: 'Ajustes', subtitle: 'Configurar tasas e información de contacto', primaryAction: 'Guardar cambios' },
};

export default function AdminAccess() {
  const { user, loading, isAdmin, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // If not logged in, redirect to auth
  useEffect(() => {
    if (!loading && !user) {
      navigate('/auth', {
        replace: true,
        state: { from: location.pathname + location.search },
      });
    }
  }, [loading, user, navigate, location.pathname, location.search]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
          className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full"
        />
      </div>
    );
  }

  // Logged in but not admin → access denied
  if (user && !isAdmin) {
    return <AccessDenied />;
  }

  // Admin verified → show dashboard
  const pageKey = location.pathname.replace(/\/$/, '') || '/admin-access/subscriptions';
  const pageConfig = adminPageConfig[pageKey] ?? {
    title: 'Panel',
    subtitle: 'Administración del sistema',
    primaryAction: 'Acción',
  };

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full">
        <AdminSidebar onSignOut={signOut} />
        <div className="flex-1 flex flex-col">
          <header className="h-[52px] flex items-center border-b border-border px-3 sm:px-4 bg-[#07070f]">
            <div className="flex min-w-0 items-center gap-3">
              <SidebarTrigger className="text-white" />
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground mb-0.5">Administrador</p>
                <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                  <h1 className="font-display font-semibold text-sm text-white truncate">
                    {pageConfig.title}
                  </h1>
                  <span className="text-[11px] text-muted-foreground truncate">
                    {pageConfig.subtitle}
                  </span>
                </div>
              </div>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                className="rounded-xl border border-border px-3 py-2 text-[11px] uppercase tracking-[0.24em] text-white/70 hover:bg-white/5 transition"
              >
                Exportar
              </button>
              <button
                type="button"
                className="rounded-xl bg-primary px-3 py-2 text-[11px] uppercase tracking-[0.24em] text-primary-foreground hover:bg-primary/90 transition"
              >
                {pageConfig.primaryAction}
              </button>
              <UserMenu />
            </div>
          </header>
          <main className="flex-1 p-3 sm:p-4 md:p-6 overflow-y-auto">
            <Routes>
              <Route index element={<Navigate to="subscriptions" replace />} />
              <Route path="users" element={<UsersSection />} />
              <Route path="inventory" element={<InventorySection />} />
              <Route path="subscriptions" element={<ErrorBoundary><AdminSubscriptionsNew /></ErrorBoundary>} />
              <Route path="sales" element={<SalesSection />} />
              <Route path="products" element={<ProductsSection />} />
              <Route path="payments" element={<PaymentsSection />} />
              <Route path="settings" element={<SettingsSection />} />
            </Routes>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function AccessDenied() {
  return (
    <div className="min-h-screen flex items-center justify-center relative">
      <div className="absolute inset-0 backdrop-blur-md bg-background/80" />
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="relative z-10 glass rounded-2xl p-8 max-w-sm w-full mx-4 text-center"
      >
        <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
          <AlertTriangle className="w-8 h-8 text-destructive" />
        </div>
        <h2 className="font-display font-bold text-xl mb-2">Acceso Denegado</h2>
        <p className="text-muted-foreground text-sm mb-4">
          Tu cuenta no tiene permisos de administrador. Contacta al administrador del sistema.
        </p>
        <a
          href="/"
          className="inline-block px-4 py-2 rounded-xl gradient-neon text-primary-foreground text-sm font-semibold"
        >
          Volver al Inicio
        </a>
      </motion.div>
    </div>
  );
}
