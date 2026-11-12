import { Suspense } from 'react';
import { Link } from 'react-router-dom';
import { useSEO } from '@/hooks/useSEO';
import { ResellerDemoModeProvider } from '@/context/ResellerDemoModeContext';
import Header from '@/components/Header';
import HeroSection from '@/components/HeroSection';
import CatalogVault from '@/components/catalog/CatalogVault';
import Features from '@/components/Features';
import CombosSection from '@/components/CombosSection';
import HowItWorksSection from '@/components/HowItWorksSection';
import { TestimonialsSection } from '@/components/shop/TestimonialsSection';
import FaqSection from '@/components/FaqSection';
import Footer from '@/components/Footer';
import WhatsAppFloat from '@/components/WhatsAppFloat';
import MobileTabBar from '@/components/MobileTabBar';
import EmergencyErrorBoundary from '@/components/EmergencyErrorBoundary';

/**
 * Página pública (sin login) para compartir como enlace directo y atraer
 * nuevos resellers: es la MISMA tienda que ve un cliente particular
 * (Header, combos, catálogo con ProductCard, etc.), pero envuelta en
 * ResellerDemoModeProvider para que useResellerPrice() — usado por
 * StandaloneCatalog, ProductCard, CombosSection y HeroSection — muestre los
 * precios y el badge "PRECIO RESELLER" sin necesitar una sesión real.
 *
 * Si deciden registrarse desde el banner, el registro es el mismo de
 * siempre (cliente particular) — el CTA los manda a /auth?intent=reseller
 * para que, tras crear la cuenta, AuthPage les muestre el aviso de escribir
 * a soporte por WhatsApp y activarlos como resellers.
 */
const ResellerDemoPage = () => {
  useSEO({
    title: 'Catálogo para resellers | Vortex',
    description: 'Consulta el catálogo digital de Vortex para resellers, sus precios y las opciones de registro y atención en Venezuela.',
    path: '/hazte-reseller',
  });

  return (
    <ResellerDemoModeProvider>
      <EmergencyErrorBoundary level="page">
        <div
          className="relative min-h-screen flex flex-col"
          style={{ background: 'hsl(222, 47%, 3%)' }}
        >
          <div className="absolute -left-8 top-12 w-96 h-[1200px] rounded-full bg-[rgba(10,120,255,0.08)] blur-[160px] pointer-events-none hidden md:block" />
          <div className="absolute right-28 top-24 w-72 h-[900px] rounded-full bg-[rgba(88,34,180,0.06)] blur-[140px] pointer-events-none hidden md:block" />

          <div className="relative z-20 bg-[#a855f7]/15 border-b border-[#a855f7]/30 px-4 py-3 text-center text-xs sm:text-sm">
            <span className="text-white">
              Estás viendo la tienda con <span className="font-semibold text-[#c084fc]">precios de reseller</span> (modo demo).
            </span>{' '}
            <Link
              to="/auth?intent=reseller"
              className="font-semibold text-[#c084fc] underline underline-offset-2 hover:text-[#d8b4fe] transition-colors"
            >
              Registrarme para revender
            </Link>
          </div>

          <Suspense fallback={null}>
            <Header />
          </Suspense>

          <main className="relative flex-1">
            <HeroSection />
            <CatalogVault />
            <CombosSection />
            <Features />
            <HowItWorksSection />
            <TestimonialsSection />
            <FaqSection />
          </main>

          <Suspense fallback={null}>
            <Footer />
          </Suspense>

          <Suspense fallback={null}>
            <WhatsAppFloat aboveTabBar />
          </Suspense>

          <MobileTabBar />
        </div>
      </EmergencyErrorBoundary>
    </ResellerDemoModeProvider>
  );
};

export default ResellerDemoPage;
