import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { Suspense, lazy, useEffect } from "react";
import { trackPageView } from "@/lib/analytics";
import { CookieConsent } from "@/components/CookieConsent";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CurrencyProvider } from '@/context/CurrencyContext';
import EmergencyErrorBoundary from "./components/EmergencyErrorBoundary";
import UpdateNotificationBanner from '@/components/UpdateNotificationBanner';
import SplashScreen from '@/components/SplashScreen';
import Index from "./pages/Index";
import BannedGuard from "./components/BannedGuard";
import MaintenanceGuard from "./components/maintenance/MaintenanceGuard";
import { AuthProvider, useAuth } from '@/hooks/useAuth';
import { initDevToolsBlocker } from '@/utils/devtoolsBlocker';
import { FirstVisitTourModal } from '@/components/onboarding/FirstVisitTourModal';
import { WhatsAppChooserDialog } from '@/components/WhatsAppChooserDialog';

// Lazy load heavy components
import { BinanceTransferNotifications } from '@/components/shop/BinanceTransferNotifications';

const ClientDashboard = lazy(() => import("./pages/ClientDashboard"));
const AdminAccess = lazy(() => import("./pages/AdminAccess"));
const AuthPage = lazy(() => import("./pages/AuthPage"));
const TermsPage = lazy(() => import("./pages/TermsPage"));
const ResellerDemoPage = lazy(() => import("./pages/ResellerDemoPage"));
const CartPage = lazy(() => import("./pages/CartPage"));
const ProfilePage = lazy(() => import("./pages/Profile"));
const ResellerDashboard = lazy(() => import("./pages/ResellerDashboard"));
const ResellerPriceComparison = lazy(() => import("./pages/ResellerPriceComparison"));
const ResellerRanking = lazy(() => import("./pages/ResellerRanking"));
const ResellerGamingPriceComparison = lazy(() => import("./pages/ResellerGamingPriceComparison"));
const ProviderPortal = lazy(() => import("./pages/ProviderPortal"));
const NotFound = lazy(() => import("./pages/NotFound"));
const KeywordLanding = lazy(() => import("./pages/KeywordLanding"));
const GameLanding = lazy(() => import("./pages/GameLanding"));


function AnalyticsTracker() {
  const location = useLocation();
  const { user, loading, isAdmin } = useAuth();

  useEffect(() => {
    // Esperamos a que se resuelva la sesión para no registrar la primera
    // visita de un usuario logueado como "Invitado" (auth.getSession() es async).
    if (loading) return;
    // El admin puede navegar la tienda para probarla, pero eso nunca debe
    // contar como actividad de un visitante/usuario normal.
    if (isAdmin) return;
    trackPageView(location.pathname, user?.id ?? null);
  }, [location.pathname, user?.id, loading, isAdmin]);

  return null;
}

function AppContent() {
  const { isAdmin, loading } = useAuth();

  useEffect(() => {
    if (loading) {
      return;
    }

    const cleanup = initDevToolsBlocker(isAdmin);
    return () => {
      cleanup?.();
    };
  }, [loading, isAdmin]);

  return (
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BinanceTransferNotifications />
        <WhatsAppChooserDialog />
        <div className="app relative min-h-screen text-white">
          <div className="relative z-10">
            <BrowserRouter>
              <AnalyticsTracker />
              <CookieConsent />
              <FirstVisitTourModal />
              <BannedGuard>
                <MaintenanceGuard>
                <Routes>
                  <Route path="/" element={<Index />} />
                  <Route path="/auth" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando...</div>}>
                      <AuthPage />
                    </Suspense>
                  } />
                  {/* Portal del proveedor: entra con su enlace privado (Admin → Proveedores). */}
                  <Route path="/proveedor/:token" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando...</div>}>
                      <ProviderPortal />
                    </Suspense>
                  } />
                  <Route path="/terminos" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando...</div>}>
                      <TermsPage />
                    </Suspense>
                  } />
                  <Route path="/hazte-reseller" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando...</div>}>
                      <ResellerDemoPage />
                    </Suspense>
                  } />
                  <Route path="/streaming" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando...</div>}>
                      <KeywordLanding variant="streaming" />
                    </Suspense>
                  } />
                  <Route path="/gaming" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando...</div>}>
                      <KeywordLanding variant="gaming" />
                    </Suspense>
                  } />
                  <Route path="/gaming/:slug" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando...</div>}>
                      <GameLanding />
                    </Suspense>
                  } />

                  <Route path="/cart" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando...</div>}>
                      <CartPage />
                    </Suspense>
                  } />
                  <Route path="/dashboard" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando...</div>}>
                      <ClientDashboard />
                    </Suspense>
                  } />
                  <Route path="/reseller" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando panel de reseller...</div>}>
                      <ResellerDashboard />
                    </Suspense>
                  } />
                  <Route path="/reseller/ranking" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando ranking...</div>}>
                      <ResellerRanking />
                    </Suspense>
                  } />
                  <Route path="/reseller/precios" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando comparativa de precios...</div>}>
                      <ResellerPriceComparison />
                    </Suspense>
                  } />
                  <Route path="/reseller/precios-gaming" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando comparativa de precios gaming...</div>}>
                      <ResellerGamingPriceComparison />
                    </Suspense>
                  } />
                  <Route path="/profile" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando perfil...</div>}>
                      <ProfilePage />
                    </Suspense>
                  } />
                  <Route path="/admin-access/*" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando panel de administración...</div>}>
                      <AdminAccess />
                    </Suspense>
                  } />
                  <Route path="*" element={
                    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando...</div>}>
                      <NotFound />
                    </Suspense>
                  } />
                </Routes>
                </MaintenanceGuard>
              </BannedGuard>
            </BrowserRouter>
          </div>
          <UpdateNotificationBanner />
          <SplashScreen />
        </div>
      </TooltipProvider>
  );
}

function App() {
  useEffect(() => {
    const connection = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
    const saveData = connection?.saveData;
    const slowNetwork = typeof connection?.effectiveType === 'string' && /2g|3g|slow-2g/.test(connection.effectiveType);
    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isMobile = window.matchMedia?.('(max-width: 768px)').matches;

    if (saveData || slowNetwork || prefersReducedMotion || isMobile) {
      document.body.classList.add('reduce-motion');
      document.body.classList.add('optimize-graphics');
    } else {
      document.body.classList.remove('reduce-motion');
      document.body.classList.remove('optimize-graphics');
    }

    document.body.style.overflowX = 'hidden';
  }, []);

  return (
    <EmergencyErrorBoundary level="page">
      <CurrencyProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </CurrencyProvider>
    </EmergencyErrorBoundary>
  );
}

export default App;
