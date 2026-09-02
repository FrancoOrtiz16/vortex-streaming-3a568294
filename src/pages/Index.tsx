import { Suspense, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useSEO } from '@/hooks/useSEO';
import Header from '@/components/Header';
import HeroSection from '@/components/HeroSection';
import CatalogVault from '@/components/catalog/CatalogVault';
import Features from '@/components/Features';
import CombosSection from '@/components/CombosSection';
import HowItWorksSection from '@/components/HowItWorksSection';
import Footer from '@/components/Footer';
import WhatsAppFloat from '@/components/WhatsAppFloat';
import EmergencyErrorBoundary from '@/components/EmergencyErrorBoundary';

const Index = () => {
  const location = useLocation();

  useSEO({
    title: 'Cuentas de Streaming en Venezuela | Vortex Streaming',
    description: 'Compra cuentas y pantallas de Netflix, Disney+, Max y Spotify en Venezuela. Pago móvil y transferencia en bolívares, entrega inmediata y soporte por WhatsApp.',
    path: '/',
  });


  useEffect(() => {
    const scrollTo = (location.state as any)?.scrollTo as string | undefined;
    if (!scrollTo) return;
    // small delay to allow the page to render
    const t = setTimeout(() => {
      const el = document.getElementById(scrollTo);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);

    return () => clearTimeout(t);
  }, [location]);
  return (
    <EmergencyErrorBoundary level="page">
      <div
        className="relative overflow-hidden min-h-screen flex flex-col"
        style={{ background: 'hsl(222, 47%, 3%)' }}
      >
        <div className="absolute -left-8 top-12 w-96 h-[1200px] rounded-full bg-[rgba(10,120,255,0.08)] blur-[160px] pointer-events-none hidden md:block" />
        <div className="absolute right-28 top-24 w-72 h-[900px] rounded-full bg-[rgba(88,34,180,0.06)] blur-[140px] pointer-events-none hidden md:block" />

        <Suspense fallback={null}>
          <Header />
        </Suspense>

        <main className="relative flex-1">
          <HeroSection />
          <Features />
          <CombosSection />
          <HowItWorksSection />
          <CatalogVault />
        </main>

        <Suspense fallback={null}>
          <Footer />
        </Suspense>

        <Suspense fallback={null}>
          <WhatsAppFloat />
        </Suspense>
      </div>
    </EmergencyErrorBoundary>
  );
};

export default Index;
