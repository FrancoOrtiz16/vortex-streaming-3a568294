import { Suspense } from 'react';
import StandaloneCatalog from '@/components/shop/StandaloneCatalog';
import EmergencyErrorBoundary from '@/components/EmergencyErrorBoundary';
import { useSEO } from '@/hooks/useSEO';

const Catalog = () => {
  useSEO({
    title: 'Catálogo de Streaming y Gaming | Vortex Streaming',
    description: 'Explora todo el catálogo: Netflix, Disney+, Max, Spotify, combos y recargas de juegos como Free Fire y PUBG. Precios en dólares y bolívares, entrega inmediata.',
    path: '/catalog',
  });

  return (
    <EmergencyErrorBoundary level="page">
      <div
        className="min-h-screen flex flex-col"
        style={{ background: 'hsl(222, 47%, 3%)' }}
      >
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Cargando catálogo...</div>}>
          <StandaloneCatalog />
        </Suspense>
      </div>
    </EmergencyErrorBoundary>
  );
};

export default Catalog;