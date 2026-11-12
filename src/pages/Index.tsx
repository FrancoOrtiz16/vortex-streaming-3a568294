import { Suspense, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useSEO } from '@/hooks/useSEO';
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

const Index = () => {
  const location = useLocation();

  useSEO({
    title: 'Vortex | Catálogo digital y recargas en Venezuela',
    description: 'Explora el catálogo digital de Vortex: entretenimiento, recargas de juegos y tarjetas digitales en Venezuela. Pagos locales y atención por WhatsApp.',
    path: '/',
  });


  useEffect(() => {
    const scrollTo = (location.state as any)?.scrollTo as string | undefined;
    if (!scrollTo) return;
    // El catálogo se carga en diferido (lazy + datos): si la sección todavía
    // no existe se reintenta unos instantes antes de rendirse.
    let tries = 0;
    let t: ReturnType<typeof setTimeout>;
    const attempt = () => {
      const el = document.getElementById(scrollTo);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (++tries < 20) t = setTimeout(attempt, 150);
    };
    t = setTimeout(attempt, 150);

    return () => clearTimeout(t);
  }, [location]);
  return (
    <EmergencyErrorBoundary level="page">
      <div
        className="relative min-h-screen flex flex-col"
        style={{ background: 'hsl(222, 47%, 3%)' }}
      >
        <div className="absolute -left-8 top-12 w-96 h-[1200px] rounded-full bg-[rgba(10,120,255,0.08)] blur-[160px] pointer-events-none hidden md:block" />
        <div className="absolute right-28 top-24 w-72 h-[900px] rounded-full bg-[rgba(88,34,180,0.06)] blur-[140px] pointer-events-none hidden md:block" />

        <Suspense fallback={null}>
          <Header />
        </Suspense>

        <main className="relative flex-1">
          {/* Orden del diseño aprobado: portada, catálogo (con accesos por
              categoría), combos, beneficios, cómo funciona, testimonios y
              preguntas frecuentes. */}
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
  );
};

export default Index;
