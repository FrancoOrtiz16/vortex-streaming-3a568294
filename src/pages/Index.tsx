import { Suspense } from 'react';
import Header from '@/components/Header';
import HeroSection from '@/components/HeroSection';
import TrustBadges from '@/components/TrustBadges';
import ComboSection from '@/components/ComboSection';
import Steps from '@/components/Steps';
import CatalogVault from '@/components/catalog/CatalogVault';
import Footer from '@/components/Footer';
import WhatsAppFloat from '@/components/WhatsAppFloat';
import MobileTabBar from '@/components/MobileTabBar';
import EmergencyErrorBoundary from '@/components/EmergencyErrorBoundary';

const Index = () => {
  return (
    <EmergencyErrorBoundary level="page">
      <div 
        className="min-h-screen flex flex-col vx-tabbar-safe"
        style={{ background: 'hsl(222, 47%, 3%)' }}
      >
        <Suspense fallback={null}>
          <Header />
        </Suspense>
        
        <main className="flex-1">
          <HeroSection />
          <TrustBadges />
          <ComboSection />
          <Steps />
          <CatalogVault />
        </main>

        <Suspense fallback={null}>
          <Footer />
        </Suspense>

        <Suspense fallback={null}>
          <WhatsAppFloat />
        </Suspense>

        <MobileTabBar />
      </div>
    </EmergencyErrorBoundary>
  );
};

export default Index;
