import { Suspense } from 'react';
import { Link } from 'react-router-dom';
import { useSEO } from '@/hooks/useSEO';
import Header from '@/components/Header';
import CatalogVault from '@/components/catalog/CatalogVault';
import Footer from '@/components/Footer';
import WhatsAppFloat from '@/components/WhatsAppFloat';
import EmergencyErrorBoundary from '@/components/EmergencyErrorBoundary';

type Variant = 'streaming' | 'gaming';

const CONTENT: Record<Variant, {
  path: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
  bullets: string[];
  crossLabel: string;
  crossTo: string;
}> = {
  streaming: {
    path: '/streaming',
    title: 'Cuentas de Netflix, Disney+, Max y Spotify en Venezuela | Vortex',
    description:
      'Cuentas y pantallas de streaming en Venezuela: Netflix, Disney+, Max y Spotify Premium. Paga con pago móvil, transferencia o Binance y recibe tus datos al instante.',
    h1: 'Cuentas de streaming en Venezuela',
    intro:
      'Compra pantallas y cuentas completas de Netflix, Disney+, Max, Spotify Premium y más. Precios en dólares con conversión automática a bolívares al elegir pago móvil o transferencia, entrega inmediata y soporte por WhatsApp.',
    bullets: [
      'Netflix Premium, Disney+, Max y Spotify Premium con garantía durante el plan contratado.',
      'Pago móvil, transferencia bancaria en bolívares o Binance Pay.',
      'Renovaciones y recordatorios automáticos antes del vencimiento.',
    ],
    crossLabel: '¿Buscas recargas de juegos? Ver recargas gaming',
    crossTo: '/gaming',
  },
  gaming: {
    path: '/gaming',
    title: 'Recargas de juegos en Venezuela: Free Fire, PUBG y más | Vortex',
    description:
      'Recarga diamantes de Free Fire, UC de PUBG Mobile y saldo de tus juegos favoritos en Venezuela. Pago móvil, transferencia o Binance con entrega rápida por ID de jugador.',
    h1: 'Recargas de juegos en Venezuela',
    intro:
      'Recargas de diamantes de Free Fire, UC de PUBG Mobile y saldo para los juegos móviles más jugados en Venezuela. Solo necesitas tu ID de jugador: pagas en bolívares o USD y acreditamos la recarga en minutos.',
    bullets: [
      'Diamantes Free Fire, UC de PUBG Mobile y recargas de otros títulos móviles.',
      'Pago móvil, transferencia en bolívares o Binance Pay.',
      'Verificación del ID de jugador antes de procesar cada recarga.',
    ],
    crossLabel: '¿Buscas cuentas de streaming? Ver catálogo de streaming',
    crossTo: '/streaming',
  },
};

const KeywordLanding = ({ variant }: { variant: Variant }) => {
  const c = CONTENT[variant];

  useSEO({ title: c.title, description: c.description, path: c.path });

  return (
    <EmergencyErrorBoundary level="page">
      <div
        className="relative overflow-hidden min-h-screen flex flex-col"
        style={{ background: 'hsl(222, 47%, 3%)' }}
      >
        <div className="absolute -left-8 top-12 w-96 h-[1200px] rounded-full bg-[rgba(10,120,255,0.08)] blur-[160px] pointer-events-none hidden md:block" />

        <Suspense fallback={null}>
          <Header />
        </Suspense>

        <main className="relative flex-1">
          <section className="container mx-auto px-4 pt-28 pb-8 max-w-3xl">
            <h1 className="font-display text-3xl md:text-4xl font-bold neon-text mb-4">{c.h1}</h1>
            <p className="text-muted-foreground leading-relaxed mb-5">{c.intro}</p>
            <ul className="space-y-2 mb-6">
              {c.bullets.map((b) => (
                <li key={b} className="text-sm text-muted-foreground flex gap-2">
                  <span className="text-primary">•</span>
                  <span>{b}</span>
                </li>
              ))}
            </ul>
            <Link
              to={c.crossTo}
              className="text-sm text-primary underline underline-offset-4 hover:opacity-80"
            >
              {c.crossLabel}
            </Link>
          </section>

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

export default KeywordLanding;
