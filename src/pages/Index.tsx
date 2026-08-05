import { Suspense, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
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
        className="min-h-screen flex flex-col" 
        style={{ background: 'hsl(222, 47%, 3%)' }}
      >
        <Suspense fallback={null}>
          <Header />
        </Suspense>
        
        <main className="flex-1">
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
