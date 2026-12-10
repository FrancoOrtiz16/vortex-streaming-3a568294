  import { useEffect, useState, type CSSProperties } from 'react';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { useSEO } from '@/hooks/useSEO';
  import { motion } from 'framer-motion';
  import { Shield, Lock, AlertTriangle, Search, ExternalLink } from 'lucide-react';
  import { useNavigate, useLocation, Routes, Route, Navigate } from 'react-router-dom';
  import { useAuth } from '@/hooks/useAuth';
  import { supabase } from '@/integrations/supabase/client';
  import { MfaChallenge } from '@/components/admin/MfaChallenge';
  import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
  import { AdminSidebar, sidebarSections } from '@/components/admin/AdminSidebar';
  import { AdminAlertsBanner } from '@/components/admin/AdminAlertsBanner';
  import { AdminBottomNav, adminBottomDestinations } from '@/components/admin/AdminBottomNav';
  import { useSupportSections, useSupportWorkspace } from '@/hooks/admin/useSupportWorkspace';
  import { useAdminPendingCounts } from '@/hooks/admin/useAdminPendingCounts';
  import { NetworkBackground } from '@/components/admin/NetworkBackground';
  import '@/components/admin/admin.css';
  import UserMenu from '@/components/UserMenu';
  import { SupportPanel } from '@/components/admin/SupportPanel';
  import { isSupportSection, supportBottomDestinations, supportPages, supportSidebarSections } from '@/components/admin/supportNavigation';
  import { SupportProjection, SupportSupervision } from '@/components/admin/SupportManagement';
  import { supportSectionColumns } from '@/components/admin/supportSectionColumns';
  import { UsersSection } from '@/components/admin/UsersSection';
  import { SalesSection } from '@/components/admin/SalesSection';
  import { ResellerRankingSection } from '@/components/admin/ResellerRankingSection';
  import { PaymentsSection } from '@/components/admin/PaymentsSection';
  import { ProviderCostsSection } from '@/components/admin/ProviderCostsSection';
  import { ProviderCatalogSection } from '@/components/admin/ProviderCatalogSection';
  import { StockSection } from '@/components/admin/StockSection';
  import { ComboStockSection } from '@/components/admin/ComboStockSection';
  import { ResellerPricingSection } from '@/components/admin/ResellerPricingSection';
  import AdminSubscriptionsNew from '@/components/admin/AdminSubscriptionsNew';
  import { InventorySection } from '@/components/admin/InventorySection';
  import { CategoriesSection } from '@/components/admin/CategoriesSection';
  import { SettingsSection } from '@/components/admin/SettingsSection';
  import { ReviewsModerationSection } from '@/components/admin/ReviewsModerationSection';
  import { GamingInventorySection } from '@/components/admin/GamingInventorySection';
  import { GamingOrdersSection } from '@/components/admin/GamingOrdersSection';
  import { GamingProviderCostsSection } from '@/components/admin/GamingProviderCostsSection';
  import { GamingResellerPricingSection } from '@/components/admin/GamingResellerPricingSection';
  import { PromoCodesSection } from '@/components/admin/PromoCodesSection';
  import { BundlePromotionsSection } from '@/components/admin/BundlePromotionsSection';
  import { PricePromotionsSection } from '@/components/admin/PricePromotionsSection';
  import { ActivitySection } from '@/components/admin/ActivitySection';
  import { AbandonedCartsSection } from '@/components/admin/AbandonedCartsSection';
  import { PurchaseReferencesSection } from '@/components/admin/PurchaseReferencesSection';
  import { OverviewSection } from '@/components/admin/OverviewSection';
  import { DeletedRecordsSection } from '@/components/admin/DeletedRecordsSection';
  import { ErrorBoundary } from '@/components/ErrorBoundary';
  import { InstallPWABanner } from '@/components/InstallPWABanner';

  const adminPageConfig: Record<string, { title: string; subtitle: string; primaryAction: string }> = {
    '/admin-access/overview': { title: 'Inicio', subtitle: 'Lo que requiere tu atención hoy', primaryAction: 'Actualizar' },
    '/admin-access/support-supervision': { title: 'Supervisión de Soporte', subtitle: 'Aprobaciones, entregas, márgenes y comisiones', primaryAction: 'Actualizar' },
    '/admin-access/receipts': { title: 'Comprobantes', subtitle: 'Decisiones pendientes e historial de pagos', primaryAction: 'Actualizar' },
    '/admin-access/users': { title: 'Usuarios', subtitle: 'Administrar cuentas y accesos', primaryAction: 'Nuevo usuario' },
    '/admin-access/inventory': { title: 'Inventario', subtitle: 'Gestionar servicios disponibles', primaryAction: 'Agregar servicio' },
    '/admin-access/subscriptions': { title: 'Suscripciones', subtitle: 'Controlar renovaciones y vencimientos', primaryAction: 'Nueva suscripción' },
    '/admin-access/sales': { title: 'Ventas', subtitle: 'Monitorizar ingresos y pedidos', primaryAction: 'Actualizar datos' },
    '/admin-access/reseller-ranking': { title: 'Ranking de Resellers', subtitle: 'Top 3 del mes por ventas nuevas', primaryAction: 'Actualizar' },
    '/admin-access/payments': { title: 'Métodos de pago', subtitle: 'Configurar canales de pago', primaryAction: 'Nuevo método' },
    '/admin-access/promo-codes': { title: 'Códigos Promocionales', subtitle: 'Códigos de referido con descuento y crédito acumulado', primaryAction: 'Nuevo código' },
    '/admin-access/bundle-promotions': { title: 'Promociones', subtitle: 'Rebajas por tiempo limitado y ofertas de complemento', primaryAction: 'Nueva promoción' },
    '/admin-access/provider-costs': { title: 'Costos de Proveedor', subtitle: 'Registra lo que pagas al proveedor por cada servicio', primaryAction: 'Nuevo costo' },
    '/admin-access/providers': { title: 'Proveedores', subtitle: 'Qué te cobra cada proveedor por producto, con duración y tipo de cuenta', primaryAction: 'Nuevo proveedor' },
    '/admin-access/stock': { title: 'Stock', subtitle: 'Cuentas de proveedor y perfiles disponibles por servicio', primaryAction: 'Nueva cuenta' },
    '/admin-access/combo-stock': { title: 'Stock de Combos', subtitle: 'Disponibilidad de cada combo y qué servicio la está limitando', primaryAction: 'Actualizar' },
    '/admin-access/reseller-pricing': { title: 'Precios de Revendedores', subtitle: 'Ajusta un precio y aplícalo a todos los resellers a la vez', primaryAction: 'Aplicar a todos' },
    '/admin-access/categories': { title: 'Categorías', subtitle: 'Gestión de categorías del catálogo', primaryAction: 'Nueva categoría' },
    '/admin-access/reviews': { title: 'Comentarios', subtitle: 'Aprobar y revisar reseñas de clientes', primaryAction: 'Gestionar reseñas' },
    '/admin-access/settings': { title: 'Ajustes', subtitle: 'Configurar tasas e información de contacto', primaryAction: 'Guardar cambios' },
    '/admin-access/gaming-inventory': { title: 'Catálogo Gaming', subtitle: 'Gestiona juegos y denominaciones de recarga', primaryAction: 'Nueva denominación' },
    '/admin-access/gaming-orders': { title: 'Pedidos Gaming', subtitle: 'Aprueba, recarga manualmente y marca como entregado', primaryAction: 'Actualizar' },
    '/admin-access/gaming-provider-costs': { title: 'Costos Proveedor Gaming', subtitle: 'Costo unitario por denominación', primaryAction: 'Nuevo costo' },
    '/admin-access/gaming-reseller-pricing': { title: 'Precios Revendedores Gaming', subtitle: 'Ajusta precios de recargas para todos los resellers', primaryAction: 'Aplicar a todos' },
    '/admin-access/activity': { title: 'Actividad', subtitle: 'Quién visitó la página, cuándo y qué hizo', primaryAction: 'Actualizar' },
    '/admin-access/abandoned-carts': { title: 'Carritos Abandonados', subtitle: 'Clientes con productos en el carrito sin completar la compra', primaryAction: 'Actualizar' },
    '/admin-access/deleted-records': { title: 'Papelera', subtitle: 'Todo lo eliminado, con sus datos completos', primaryAction: 'Actualizar' },
    '/admin-access/purchase-references': { title: 'Referencias de Compra', subtitle: 'Busca una compra por cliente, servicio o los últimos 4 dígitos del teléfono', primaryAction: 'Actualizar' },
  };



  export default function AdminAccess() {
    const [queryClient] = useState(() => new QueryClient());

    return (
      <QueryClientProvider client={queryClient}>
        <AdminAccessContent />
      </QueryClientProvider>
    );
  }

  function AdminAccessContent() {
    useSEO({
      title: 'Panel de administración | Vortex',
      description: 'Panel de administración de Vortex.',
      path: '/admin-access',
      noindex: true,
    });
    const { user, loading, isAdmin, isSupport, isBanned, signOut } = useAuth();
    const canAccess = isAdmin || (isSupport && !isBanned);
    const navigate = useNavigate();
    const location = useLocation();

    // Verificación en dos pasos: si el admin tiene un factor TOTP activo pero
    // la sesión actual todavía no lo verificó (aal1 en vez de aal2), se pide
    // el código antes de mostrar cualquier dato del panel.
    const [checkedUserId, setCheckedUserId] = useState<string | null>(null);
    const [aalError, setAalError] = useState(false);
    const [needsMfaChallenge, setNeedsMfaChallenge] = useState(false);
    const [aalRetryToken, setAalRetryToken] = useState(0);

    // If not logged in, redirect to auth
    useEffect(() => {
      if (!loading && !user) {
        navigate('/auth', {
          replace: true,
          state: { from: location.pathname + location.search },
        });
      }
    }, [loading, user, navigate, location.pathname, location.search]);

    useEffect(() => {
      if (!user || !canAccess) {
        setCheckedUserId(null);
        setAalError(false);
        return;
      }
      let cancelled = false;
      setCheckedUserId(null);
      supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data, error }) => {
        if (cancelled) return;
        // Fallar cerrado: si esta consulta no responde bien (red, rate limit,
        // token en refresh) no hay forma de saber si la sesión ya pasó aal2,
        // así que no se asume que sí — se bloquea el panel con reintento en
        // vez de dejar pasar una sesión que podría seguir en aal1.
        if (error || !data) {
          setAalError(true);
          setCheckedUserId(user.id);
          return;
        }
        setNeedsMfaChallenge(data.nextLevel === 'aal2' && data.currentLevel !== 'aal2');
        setAalError(false);
        setCheckedUserId(user.id);
      });
      return () => {
        cancelled = true;
      };
    }, [user?.id, canAccess, aalRetryToken]);

    const verified = user && canAccess && !loading && checkedUserId === user.id && !aalError && !needsMfaChallenge;
    const pendingCounts = useAdminPendingCounts(Boolean(verified && isAdmin));
    const operatorId = verified && !isAdmin ? user.id : undefined;
    const permissions = useSupportSections(operatorId);
    const allowed = new Set(permissions.isError ? [] : permissions.data ?? []);
    const wantsWorkspace = ['overview', 'orders', 'receipts', 'subscriptions', 'gaming-orders'].some((section) => allowed.has(section));
    const workspace = useSupportWorkspace(operatorId, wantsWorkspace);
    const badges = isAdmin ? pendingCounts : {
      supportOrders: workspace.data?.orders,
      supportReceipts: workspace.data?.receipts,
      supportGaming: workspace.data?.gaming,
    };

    if (loading || (user && canAccess && checkedUserId !== user.id)) {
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
    if (user && !canAccess) {
      return <AccessDenied />;
    }

    if (user && canAccess && aalError) {
      return (
        <AalCheckError
          onRetry={() => setAalRetryToken((n) => n + 1)}
          onSignOut={signOut}
        />
      );
    }

    if (user && canAccess && needsMfaChallenge) {
      return (
        <MfaChallenge
          onVerified={() => setNeedsMfaChallenge(false)}
          onCancel={signOut}
        />
      );
    }

    if (!user) return null;

    const pageKey = location.pathname.replace(/\/+$/, '');
    const supportKey = pageKey.slice('/admin-access/'.length);
    const supportSection = !isAdmin && allowed.has(supportKey) && isSupportSection(supportKey) ? supportKey : null;
    const projectedSection = !isAdmin && allowed.has(supportKey) && Object.prototype.hasOwnProperty.call(supportSectionColumns, supportKey)
      ? supportKey as keyof typeof supportSectionColumns : null;
    const sectionKey = (url: string) => url.slice('/admin-access/'.length);
    const sections = isAdmin ? sidebarSections : [
      ...supportSidebarSections,
      ...sidebarSections.map(({ label, items }) => ({ label, items: items.filter((item) => !isSupportSection(sectionKey(item.url))) })),
    ].map(({ label, items }) => ({ label, items: items.filter((item) => allowed.has(sectionKey(item.url))) })).filter(({ items }) => items.length);
    if (!isAdmin && permissions.isSuccess && !supportSection && !projectedSection) {
      const fallback = sections[0]?.items[0]?.url ?? '/admin-access';
      if (pageKey !== fallback) return <Navigate to={fallback} replace state={{ restricted: pageKey !== '/admin-access' }} />;
    }
    const syncStatus = isAdmin || (permissions.isSuccess && (!wantsWorkspace || workspace.isSuccess)) ? 'Sincronizado'
      : permissions.isError || (wantsWorkspace && workspace.isError) ? 'Sin sincronizar' : 'Sincronizando';
    const pageConfig = (supportSection ? supportPages[supportSection] : adminPageConfig[pageKey]) ?? {
      title: 'Panel',
      subtitle: 'Administración del sistema',
      primaryAction: 'Acción',
    };

    return (
      <SidebarProvider style={{ '--sidebar-width': '216px', '--sidebar-width-icon': '60px' } as CSSProperties}>
        <div className="admin-root w-full">
          <NetworkBackground />
          <AdminSidebar onSignOut={signOut} sections={sections} role={isAdmin ? 'admin' : 'support'} pendingCounts={badges} />
          <div className="flex-1 flex flex-col min-w-0 min-h-0 relative z-10">
            <InstallPWABanner />
            <header className="admin-topbar">
              <div className="left">
                {/* En celular el menú se abre con "Más" de la barra inferior y
                    la cuenta está en el pie de ese menú: aquí sobraban. */}
                <SidebarTrigger aria-label="Alternar menú lateral" className="hidden text-white md:inline-flex" />
                <div>
                  <div className="title truncate max-w-[45vw] sm:max-w-none">{pageConfig.title}</div>
                  <div className="subtitle hidden sm:block">{pageConfig.subtitle}</div>
                </div>
              </div>
              {/* Busca en Suscripciones (cliente, correo, servicio o ID). Antes
                  este campo no hacía nada. */}
              {(isAdmin || allowed.has('subscriptions')) && <form
                className="admin-search hidden md:flex"
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = new FormData(e.currentTarget).get('q')?.toString().trim() ?? '';
                  navigate(`/admin-access/subscriptions${q ? `?q=${encodeURIComponent(q)}` : ''}`);
                }}
              >
                <Search className="w-3.5 h-3.5 text-white/30 shrink-0" />
                <input type="search" name="q" placeholder="Buscar cliente, correo, servicio o ID…" aria-label="Buscar en suscripciones" />
              </form>}
              <div className="right">
                <div className="hidden sm:flex" style={{ alignItems: 'center', gap: 8 }}>
                  <div className={`w-1.5 h-1.5 rounded-full ${syncStatus === 'Sincronizado' ? 'bg-green-500' : 'bg-amber-400'}`} />
                  <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>{syncStatus}</span>
                </div>
                <a href="/" className="admin-store-link hidden sm:inline-flex" title="Ver la tienda">
                  <ExternalLink className="w-3.5 h-3.5" />
                  Ver tienda
                </a>
                <div className="hidden md:block">
                  <UserMenu supportPanel={!isAdmin} />
                </div>
              </div>
            </header>
            <main className="admin-main">
              {/* En el inicio los pendientes ya están en "Para hacer hoy". */}
              {isAdmin && pageKey !== '/admin-access/overview' && <AdminAlertsBanner counts={pendingCounts} />}
              {(() => {
                // Grupo del menú de esta sección ("Catálogo y precios", …).
                if (['/admin-access/overview', '/admin-access/subscriptions', '/admin-access/gaming-orders'].includes(pageKey)) return null;
                const group = sections.find((g) => g.items.some((i) => i.url === pageKey));
                return group ? <p className="admin-eyebrow">{group.label}</p> : null;
              })()}
              {!isAdmin && location.state?.restricted && <p role="alert" className="rq-bar mb-4">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Acceso restringido. Solicita el permiso al administrador.
              </p>}
              {supportSection ? (
                <SupportPanel section={supportSection} userId={user.id} workspace={workspace} allowed={allowed} />
              ) : projectedSection ? (
                <SupportProjection key={projectedSection} section={projectedSection} title={pageConfig.title} userId={user.id} />
              ) : !isAdmin ? (
                <div className="admin-card p-5">
                  {permissions.isPending && <p role="status">Cargando permisos…</p>}
                  {permissions.isError && <p role="alert">No se pudieron verificar tus permisos. <button className="admin-btn" onClick={() => void permissions.refetch()}>Reintentar</button></p>}
                  {permissions.isSuccess && <p>Tu cuenta todavía no tiene acceso a secciones del panel.</p>}
                </div>
              ) : <Routes>
                <Route index element={<Navigate to="overview" replace />} />
                <Route path="overview" element={<OverviewSection />} />
                <Route path="receipts" element={<SupportPanel section="receipts" userId={user.id} workspace={workspace} allowed={new Set(['receipts', 'subscriptions', 'gaming-orders'])} />} />
                <Route path="support-supervision" element={<SupportSupervision />} />
                <Route path="users" element={<UsersSection />} />
                <Route path="inventory" element={<InventorySection />} />
                <Route path="categories" element={<CategoriesSection />} />
                <Route path="subscriptions" element={<ErrorBoundary><AdminSubscriptionsNew /></ErrorBoundary>} />
                <Route path="sales" element={<SalesSection />} />
                <Route path="reseller-ranking" element={<ResellerRankingSection />} />
                <Route path="provider-costs" element={<ProviderCostsSection />} />
                <Route path="providers" element={<ProviderCatalogSection />} />
                <Route path="stock" element={<StockSection />} />
                <Route path="combo-stock" element={<ComboStockSection />} />
                <Route path="reseller-pricing" element={<ResellerPricingSection />} />
                <Route path="payments" element={<PaymentsSection />} />
                <Route path="promo-codes" element={<PromoCodesSection />} />
                <Route path="bundle-promotions" element={<div className="space-y-10"><PricePromotionsSection /><BundlePromotionsSection /></div>} />
                <Route path="reviews" element={<ReviewsModerationSection />} />
                <Route path="settings" element={<SettingsSection />} />
                <Route path="gaming-inventory" element={<GamingInventorySection />} />
                <Route path="gaming-orders" element={<GamingOrdersSection />} />
                <Route path="gaming-provider-costs" element={<GamingProviderCostsSection />} />
                <Route path="gaming-reseller-pricing" element={<GamingResellerPricingSection />} />
                <Route path="activity" element={<ActivitySection />} />
                <Route path="abandoned-carts" element={<AbandonedCartsSection />} />
                <Route path="purchase-references" element={<PurchaseReferencesSection />} />
                <Route path="deleted-records" element={<DeletedRecordsSection />} />
              </Routes>}
            </main>
            <AdminBottomNav destinations={isAdmin ? adminBottomDestinations : supportBottomDestinations.filter((item) => allowed.has(sectionKey(item.url)))} pendingCounts={badges} />
          </div>
        </div>
      </SidebarProvider>
    );
  }

  function AalCheckError({ onRetry, onSignOut }: { onRetry: () => void; onSignOut: () => void }) {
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
          <h2 className="font-display font-bold text-xl mb-2">No se pudo verificar la sesión</h2>
          <p className="text-muted-foreground text-sm mb-4">
            No se pudo confirmar el estado de la verificación en dos pasos. Por seguridad, no se
            muestra el panel hasta confirmarlo. Reintentá o cerrá sesión.
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={onRetry}
              className="inline-block px-4 py-2 rounded-xl gradient-neon text-primary-foreground text-sm font-semibold"
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-block px-4 py-2 rounded-xl border border-border text-sm font-semibold"
            >
              Cerrar sesión
            </button>
          </div>
        </motion.div>
      </div>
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
