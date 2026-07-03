import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, Lock, AlertTriangle } from 'lucide-react';
import { useNavigate, useLocation, Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { AdminSidebar } from '@/components/admin/AdminSidebar';
import '@/components/admin/admin.css';
import UserMenu from '@/components/UserMenu';
import { UsersSection } from '@/components/admin/UsersSection';
import { SalesSection } from '@/components/admin/SalesSection';
import { ProductsSection } from '@/components/admin/ProductsSection';
import { PaymentsSection } from '@/components/admin/PaymentsSection';
import { ProviderCostsSection } from '@/components/admin/ProviderCostsSection';
import AdminSubscriptionsNew from '@/components/admin/AdminSubscriptionsNew';
import { InventorySection } from '@/components/admin/InventorySection';
import { CategoriesSection } from '@/components/admin/CategoriesSection';
import { SettingsSection } from '@/components/admin/SettingsSection';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { InstallPWABanner } from '@/components/InstallPWABanner';

const adminPageConfig: Record<string, { title: string; subtitle: string; primaryAction: string }> = {
  '/admin-access/users': { title: 'Usuarios', subtitle: 'Administrar cuentas y accesos', primaryAction: 'Nuevo usuario' },
  '/admin-access/inventory': { title: 'Inventario', subtitle: 'Gestionar servicios disponibles', primaryAction: 'Agregar servicio' },
  '/admin-access/subscriptions': { title: 'Suscripciones', subtitle: 'Controlar renovaciones y vencimientos', primaryAction: 'Nueva suscripción' },
  '/admin-access/sales': { title: 'Ventas', subtitle: 'Monitorizar ingresos y pedidos', primaryAction: 'Actualizar datos' },
  '/admin-access/payments': { title: 'Pagos', subtitle: 'Configurar canales de pago', primaryAction: 'Nuevo método' },
  '/admin-access/provider-costs': { title: 'Costos de Proveedor', subtitle: 'Registra lo que pagas al proveedor por cada servicio', primaryAction: 'Nuevo costo' },
  '/admin-access/categories': { title: 'Categorías', subtitle: 'Gestión de categorías del catálogo', primaryAction: 'Nueva categoría' },
  '/admin-access/settings': { title: 'Ajustes', subtitle: 'Configurar tasas e información de contacto', primaryAction: 'Guardar cambios' },
};

function PageTransition({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="page-transition"
    >
      {children}
    </motion.div>
  );
}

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
      <div className="admin-root w-full">
        <AdminSidebar onSignOut={signOut} />
        <div className="flex-1 flex flex-col min-w-0">
          <InstallPWABanner />
          <header className="admin-topbar">
            <div className="left">
              <SidebarTrigger className="text-white lg:hidden" />
              <div>
                <div className="title truncate max-w-[45vw] sm:max-w-none">{pageConfig.title}</div>
                <div className="subtitle hidden sm:block">{pageConfig.subtitle}</div>
              </div>
            </div>
            <div className="right">
              <div className="hidden sm:flex" style={{ alignItems: 'center', gap: 8 }}>
                <div className={`w-1.5 h-1.5 rounded-full ${'bg-green-500'}`} />
                <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>Sincronizado</span>
              </div>
              <UserMenu />
            </div>
          </header>
          <main className="admin-main" key={location.pathname}>
            <AnimatePresence mode="wait" initial={false}>
              <Routes location={location} key={location.pathname}>
                <Route index element={<PageTransition><Navigate to="subscriptions" replace /></PageTransition>} />
                <Route path="users" element={<PageTransition><UsersSection /></PageTransition>} />
                <Route path="inventory" element={<PageTransition><InventorySection /></PageTransition>} />
                <Route path="categories" element={<PageTransition><CategoriesSection /></PageTransition>} />
                <Route path="subscriptions" element={<PageTransition><ErrorBoundary><AdminSubscriptionsNew /></ErrorBoundary></PageTransition>} />
                <Route path="sales" element={<PageTransition><SalesSection /></PageTransition>} />
                <Route path="products" element={<PageTransition><ProductsSection /></PageTransition>} />
                <Route path="provider-costs" element={<PageTransition><ProviderCostsSection /></PageTransition>} />
                <Route path="payments" element={<PageTransition><PaymentsSection /></PageTransition>} />
                <Route path="settings" element={<PageTransition><SettingsSection /></PageTransition>} />
              </Routes>
            </AnimatePresence>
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
