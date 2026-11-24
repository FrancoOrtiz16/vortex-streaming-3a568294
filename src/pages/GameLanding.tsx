import { Suspense, useMemo, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Gamepad2, Loader2, ShoppingCart } from 'lucide-react';
import { useSEO } from '@/hooks/useSEO';
import { useJsonLd } from '@/hooks/useJsonLd';
import { useGamingProducts } from '@/hooks/useGamingProducts';
import useResellerGamingPrice from '@/hooks/useResellerGamingPrice';
import { useCurrency } from '@/context/CurrencyContext';
import { getGameLandingBySlug, GAME_LANDINGS } from '@/data/gameLandings';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import WhatsAppFloat from '@/components/WhatsAppFloat';
import EmergencyErrorBoundary from '@/components/EmergencyErrorBoundary';
import GamingTopupDialog from '@/components/shop/GamingTopupDialog';
import type { GamingGroup } from '@/components/shop/GamingTopupGrid';

import { SITE_URL } from '../../routes.config.js';

const formatUSD = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const GameLanding = () => {
  const { slug } = useParams<{ slug: string }>();
  const landing = getGameLandingBySlug(slug);
  const { products, loading } = useGamingProducts();
  const { getPrice } = useResellerGamingPrice();
  const { convertToVES, formatMoney } = useCurrency();
  const [openGroup, setOpenGroup] = useState<GamingGroup | null>(null);

  const items = useMemo(() => {
    if (!landing) return [];
    return products
      .filter((p) => p.game_name === landing.gameName)
      .sort((a, b) => a.sort_order - b.sort_order);
  }, [products, landing]);

  const priced = useMemo(
    () => items.map((item) => ({ item, price: getPrice(item.id, item.price) })),
    [items, getPrice],
  );

  const cheapest = priced.length ? Math.min(...priced.map((p) => p.price)) : null;

  useSEO({
    title: landing ? `${landing.title} | Vortex` : 'Recargas de juegos | Vortex',
    description: landing?.description ?? 'Recargas de juegos y gift cards en Venezuela.',
    path: landing ? `/gaming/${landing.slug}` : '/gaming',
  });

  const jsonLd = useMemo(() => {
    if (!landing || priced.length === 0) return null;
    const url = `${SITE_URL}/gaming/${landing.slug}`;
    return [
      {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: landing.h1,
        description: landing.description,
        brand: { '@type': 'Brand', name: landing.gameName },
        url,
        offers: {
          '@type': 'AggregateOffer',
          priceCurrency: 'USD',
          lowPrice: Math.min(...priced.map((p) => p.price)).toFixed(2),
          highPrice: Math.max(...priced.map((p) => p.price)).toFixed(2),
          offerCount: priced.length,
          availability: 'https://schema.org/InStock',
          areaServed: 'VE',
          seller: { '@type': 'Organization', name: 'Vortex' },
        },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${SITE_URL}/` },
          { '@type': 'ListItem', position: 2, name: 'Recargas de juegos', item: `${SITE_URL}/gaming` },
          { '@type': 'ListItem', position: 3, name: landing.h1, item: url },
        ],
      },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: landing.faqs.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      },
    ];
  }, [landing, priced]);

  useJsonLd('game-landing-jsonld', jsonLd);

  if (!landing) return <Navigate to="/gaming" replace />;

  const logoItem = items.find((i) => i.image_url);
  const others = GAME_LANDINGS.filter((g) => g.slug !== landing.slug).slice(0, 6);

  return (
    <EmergencyErrorBoundary level="page">
      <div className="relative min-h-screen flex flex-col" style={{ background: 'hsl(222, 47%, 3%)' }}>
        <div className="absolute -left-8 top-12 w-96 h-[1200px] rounded-full bg-[rgba(10,120,255,0.08)] blur-[160px] pointer-events-none hidden md:block" />

        <Suspense fallback={null}>
          <Header />
        </Suspense>

        <main className="relative flex-1 container mx-auto px-4 pt-28 pb-12 max-w-3xl">
          <nav aria-label="Ruta de navegación" className="text-xs text-muted-foreground mb-4">
            <Link to="/" className="hover:text-primary">Inicio</Link>
            <span className="mx-2">/</span>
            <Link to="/gaming" className="hover:text-primary">Recargas de juegos</Link>
            <span className="mx-2">/</span>
            <span className="text-foreground/80">{landing.gameName}</span>
          </nav>

          <header className="flex items-center gap-4 mb-5">
            {logoItem?.image_url ? (
              <img
                src={logoItem.image_url}
                alt={`Logo de ${landing.gameName}`}
                className="w-16 h-16 object-contain"
                loading="eager"
              />
            ) : (
              <Gamepad2 className="w-10 h-10 text-primary" aria-hidden="true" />
            )}
            <div>
              <h1 className="font-display text-2xl md:text-4xl font-bold neon-text">{landing.h1}</h1>
              {cheapest !== null && (
                <p className="text-sm text-muted-foreground mt-1">
                  Desde <span className="text-foreground font-semibold">{formatUSD(cheapest)}</span>{' '}
                  ({formatMoney(convertToVES(cheapest), 'VES')})
                </p>
              )}
            </div>
          </header>

          <p className="text-muted-foreground leading-relaxed mb-6">{landing.intro}</p>

          <section aria-labelledby="denominaciones" className="mb-10">
            <h2 id="denominaciones" className="font-display text-xl font-bold mb-3">
              Precios de {landing.gameName} hoy
            </h2>
            {loading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
              </div>
            ) : priced.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Ahora mismo no hay denominaciones disponibles de {landing.gameName}. Escríbenos por WhatsApp y te avisamos
                cuando vuelva el stock.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.03]">
                  <table className="w-full text-sm">
                    <caption className="sr-only">
                      Denominaciones y precios de {landing.gameName} en dólares y bolívares
                    </caption>
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                        <th scope="col" className="px-4 py-3 font-semibold">Paquete</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Precio (USD)</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Precio (Bs.)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {priced.map(({ item, price }) => (
                        <tr key={item.id} className="border-t border-white/5">
                          <td className="px-4 py-3 text-foreground">{item.package_name}</td>
                          <td className="px-4 py-3 font-semibold text-primary">{formatUSD(price)}</td>
                          <td className="px-4 py-3 text-muted-foreground">{formatMoney(convertToVES(price), 'VES')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] text-muted-foreground mt-2">
                  Los precios en bolívares se calculan con la tasa vigente en la tienda y pueden variar cada día.
                </p>
                <button
                  type="button"
                  onClick={() => setOpenGroup({ gameName: landing.gameName, items })}
                  className="mt-4 w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl px-5 h-11 font-semibold gradient-neon text-primary-foreground transition-transform active:scale-95"
                >
                  <ShoppingCart className="w-4 h-4" aria-hidden="true" />
                  Comprar recarga de {landing.gameName}
                </button>
              </>
            )}
          </section>

          <section aria-labelledby="requisitos" className="mb-10">
            <h2 id="requisitos" className="font-display text-xl font-bold mb-3">¿Qué necesitas para recargar?</h2>
            <ul className="space-y-2">
              {landing.requirements.map((r) => (
                <li key={r} className="text-sm text-muted-foreground flex gap-2">
                  <span className="text-primary" aria-hidden="true">•</span>
                  <span>{r}</span>
                </li>
              ))}
              <li className="text-sm text-muted-foreground flex gap-2">
                <span className="text-primary" aria-hidden="true">•</span>
                <span>Comprobante del pago móvil, transferencia o Binance para verificar la compra.</span>
              </li>
            </ul>
          </section>

          <section aria-labelledby="pagos" className="mb-10">
            <h2 id="pagos" className="font-display text-xl font-bold mb-3">Formas de pago desde Venezuela</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Aceptamos pago móvil y transferencia bancaria en bolívares, Binance y efectivo en dólares coordinado por
              WhatsApp. Los precios se muestran en dólares y se convierten a bolívares al elegir pago móvil o
              transferencia, con la tasa que mantenemos actualizada en la tienda.
            </p>
          </section>

          <section aria-labelledby="faq" className="mb-10">
            <h2 id="faq" className="font-display text-xl font-bold mb-3">Preguntas frecuentes</h2>
            <dl className="space-y-4">
              {landing.faqs.map((f) => (
                <div key={f.q}>
                  <dt className="text-sm font-semibold text-foreground">{f.q}</dt>
                  <dd className="text-sm text-muted-foreground mt-1 leading-relaxed">{f.a}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="otras" className="mb-4">
            <h2 id="otras" className="font-display text-xl font-bold mb-3">Otras recargas disponibles</h2>
            <ul className="flex flex-wrap gap-2">
              {others.map((g) => (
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
            <Link to="/gaming" className="inline-block mt-4 text-sm text-primary underline underline-offset-4">
              Ver todas las recargas de juegos
            </Link>
          </section>
        </main>

        <GamingTopupDialog group={openGroup} onOpenChange={(open) => { if (!open) setOpenGroup(null); }} />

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

export default GameLanding;
