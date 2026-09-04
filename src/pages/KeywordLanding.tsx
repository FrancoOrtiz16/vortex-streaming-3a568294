import { Suspense, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useSEO } from '@/hooks/useSEO';
import { useJsonLd } from '@/hooks/useJsonLd';
import { GAME_LANDINGS } from '@/data/gameLandings';
import Header from '@/components/Header';
import CatalogVault from '@/components/catalog/CatalogVault';
import Footer from '@/components/Footer';
import WhatsAppFloat from '@/components/WhatsAppFloat';
import EmergencyErrorBoundary from '@/components/EmergencyErrorBoundary';

const SITE_URL = 'https://vortex-streaming.lovable.app';

type Variant = 'streaming' | 'gaming';

interface Section {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

const PAYMENTS_SECTION: Section = {
  heading: 'Formas de pago en Venezuela',
  paragraphs: [
    'Todos los precios se muestran en dólares y se convierten a bolívares con la tasa que mantenemos actualizada en la tienda. La conversión aparece automáticamente al elegir pago móvil o transferencia bancaria en el checkout.',
  ],
  bullets: [
    'Pago móvil desde cualquier banco venezolano.',
    'Transferencia bancaria en bolívares.',
    'Binance (USDT) para quienes prefieren pagar en dólares.',
    'Efectivo en divisas coordinado por WhatsApp.',
  ],
};

const STEPS_SECTION: Section = {
  heading: 'Cómo comprar paso a paso',
  bullets: [
    'Elige el servicio o la recarga en el catálogo y agrégalo al carrito.',
    'Selecciona tu método de pago: si eliges pago móvil o transferencia verás el monto exacto en bolívares.',
    'Realiza el pago y sube el comprobante desde la misma pantalla.',
    'Verificamos el pago y te entregamos la cuenta o la recarga, con aviso por WhatsApp.',
  ],
};

const CONTENT: Record<Variant, {
  path: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
  bullets: string[];
  sections: Section[];
  faqs: { q: string; a: string }[];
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
      'Compra pantallas y cuentas completas de Netflix, Disney+, Max, Spotify Premium y más desde Venezuela, sin tarjeta de crédito internacional. Precios en dólares con conversión a bolívares al elegir pago móvil o transferencia, entrega verificada y soporte por WhatsApp.',
    bullets: [
      'Netflix, Disney+, Max, Spotify Premium y combos con varios servicios a precio reducido.',
      'Pago móvil, transferencia bancaria en bolívares o Binance.',
      'Recordatorios automáticos antes del vencimiento y renovación en un clic desde tu panel.',
    ],
    sections: [
      {
        heading: '¿Por qué comprar streaming en Venezuela con nosotros?',
        paragraphs: [
          'La mayoría de las plataformas de streaming cobran en dólares con tarjetas internacionales que no todo el mundo tiene en Venezuela. Nosotros resolvemos esa parte: pagas en bolívares con pago móvil o transferencia desde tu banco local, o en dólares con Binance, y recibes los datos de acceso ya listos para usar.',
          'Cada cuenta queda registrada en tu panel de cliente con su fecha de vencimiento, así sabes exactamente cuándo renovar y no pierdes el acceso a mitad de una serie.',
        ],
      },
      PAYMENTS_SECTION,
      STEPS_SECTION,
      {
        heading: 'Servicios más pedidos',
        bullets: [
          'Netflix: pantallas y cuentas completas, ideal para ver en TV, celular o laptop.',
          'Disney+: catálogo de Disney, Pixar, Marvel, Star Wars y deportes.',
          'Max: series y películas de HBO y Warner.',
          'Spotify Premium: música sin anuncios y descargas offline.',
        ],
      },
    ],
    faqs: [
      {
        q: '¿Puedo pagar en bolívares?',
        a: 'Sí. Los precios se muestran en dólares y al elegir pago móvil o transferencia el sistema convierte el total a bolívares con la tasa vigente de la tienda.',
      },
      {
        q: '¿Cuánto tarda la entrega?',
        a: 'Verificamos cada comprobante manualmente y entregamos los datos apenas confirmamos el pago; te avisamos por WhatsApp y también quedan en tu panel de cliente.',
      },
      {
        q: '¿Qué pasa cuando se vence mi cuenta?',
        a: 'Tu panel muestra la fecha de vencimiento con un indicador de color y puedes renovar desde ahí. También te enviamos un recordatorio antes de que expire.',
      },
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
      'Recargas de diamantes de Free Fire, UC de PUBG Mobile, Mobile Legends, Honor of Kings y gift cards de Steam, PlayStation, Google Play y Apple. Solo necesitas tu ID de jugador: pagas en bolívares o dólares y acreditamos la recarga tras verificar el pago.',
    bullets: [
      'Diamantes, UC y saldo para los juegos móviles más jugados en Venezuela.',
      'Gift cards de Steam, PSN, Xbox Game Pass, Google Play, Apple y Roblox.',
      'Pago móvil, transferencia en bolívares o Binance, sin tarjeta internacional.',
    ],
    sections: [
      {
        heading: 'Recarga sin tarjeta internacional',
        paragraphs: [
          'Las tiendas dentro de los juegos piden tarjetas o métodos que casi nunca funcionan desde Venezuela. Con nosotros pagas con pago móvil, transferencia en bolívares o Binance, nos das tu ID de jugador y acreditamos la recarga directamente en tu cuenta.',
          'Nunca pedimos tu contraseña: para las recargas por ID basta con el número de jugador (y el ID de servidor en juegos como Mobile Legends).',
        ],
      },
      PAYMENTS_SECTION,
      STEPS_SECTION,
    ],
    faqs: [
      {
        q: '¿Cómo recargo un juego desde Venezuela?',
        a: 'Eliges el juego y la denominación, envías tu ID de jugador, pagas con pago móvil, transferencia o Binance y subes el comprobante. Al verificarlo acreditamos la recarga.',
      },
      {
        q: '¿Necesito dar mi contraseña del juego?',
        a: 'No. Las recargas se hacen con el ID de jugador. Solo en gift cards y algunos servicios necesitamos un correo para enviarte el código.',
      },
      {
        q: '¿Cuánto tarda la entrega?',
        a: 'Cada pedido se procesa de forma manual y verificada, y te avisamos por WhatsApp apenas queda acreditado.',
      },
    ],
    crossLabel: '¿Buscas cuentas de streaming? Ver catálogo de streaming',
    crossTo: '/streaming',
  },
};

const KeywordLanding = ({ variant }: { variant: Variant }) => {
  const c = CONTENT[variant];

  useSEO({ title: c.title, description: c.description, path: c.path });

  const jsonLd = useMemo(
    () => ({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: c.h1, item: `${SITE_URL}${c.path}` },
      ],
    }),
    [c.h1, c.path],
  );

  useJsonLd('keyword-landing-jsonld', jsonLd);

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
                  <span className="text-primary" aria-hidden="true">•</span>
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

          {variant === 'gaming' && (
            <section className="container mx-auto px-4 py-8 max-w-3xl" aria-labelledby="juegos-disponibles">
              <h2 id="juegos-disponibles" className="font-display text-xl font-bold mb-3">
                Recargas por juego
              </h2>
              <p className="text-sm text-muted-foreground mb-4">
                Entra al juego que te interesa para ver todas sus denominaciones con el precio en dólares y en
                bolívares, y qué datos necesitas para recibir la recarga.
              </p>
              <ul className="flex flex-wrap gap-2">
                {GAME_LANDINGS.map((g) => (
                  <li key={g.slug}>
                    <Link
                      to={`/gaming/${g.slug}`}
                      className="inline-block rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-muted-foreground hover:text-primary hover:border-primary/40 transition-colors"
                    >
                      {g.gameName}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="container mx-auto px-4 pb-8 max-w-3xl space-y-8">
            {c.sections.map((s) => (
              <section key={s.heading} aria-label={s.heading}>
                <h2 className="font-display text-xl font-bold mb-3">{s.heading}</h2>
                {s.paragraphs?.map((p) => (
                  <p key={p} className="text-sm text-muted-foreground leading-relaxed mb-3">
                    {p}
                  </p>
                ))}
                {s.bullets && (
                  <ul className="space-y-2">
                    {s.bullets.map((b) => (
                      <li key={b} className="text-sm text-muted-foreground flex gap-2">
                        <span className="text-primary" aria-hidden="true">•</span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}

            <section aria-labelledby="faq-landing">
              <h2 id="faq-landing" className="font-display text-xl font-bold mb-3">
                Preguntas frecuentes
              </h2>
              <dl className="space-y-4">
                {c.faqs.map((f) => (
                  <div key={f.q}>
                    <dt className="text-sm font-semibold text-foreground">{f.q}</dt>
                    <dd className="text-sm text-muted-foreground mt-1 leading-relaxed">{f.a}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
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
