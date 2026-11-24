import { Zap } from 'lucide-react';
import { ReactNode, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useProducts, Product } from '@/hooks/useProducts';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useTopSellingServiceIds } from '@/hooks/useTopSellingServiceIds';
import { usePublicStoreStats } from '@/hooks/usePublicStoreStats';
import { useCurrency } from '@/context/CurrencyContext';
import { getServiceStyles, priceGlowStyle } from '@/lib/serviceStyles';
import ServiceLogo from '@/components/shop/ServiceLogo';
import PromoCountdownBadge from '@/components/shop/PromoCountdownBadge';
import { TestimonialsSection } from '@/components/shop/TestimonialsSection';
import { isPromoSaving, promoDiscountPercent } from '@/lib/servicePricePromotions';

const Stat = ({ value, label }: { value: string; label: string }) => (
  <div>
    <b className="disp">{value}</b>
    <small className="mut">{label}</small>
  </div>
);

const formatCount = (value: number) => value.toLocaleString('es-VE');

/** Números reales de la base (usePublicStoreStats). Mientras cargan, o si
 * todavía no hay datos, no se muestra nada en su lugar. */
const StoreStats = () => {
  const stats = usePublicStoreStats();
  if (!stats) return null;
  return (
    <>
      {stats.deliveredOrders > 0 && (
        <Stat
          value={formatCount(stats.deliveredOrders)}
          label={stats.deliveredOrders === 1 ? 'pedido entregado' : 'pedidos entregados'}
        />
      )}
      {stats.reviewCount > 0 && stats.averageRating !== null && (
        <Stat
          value={`${stats.averageRating.toLocaleString('es-VE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}/5`}
          label={`${formatCount(stats.reviewCount)} ${stats.reviewCount === 1 ? 'opinión verificada' : 'opiniones verificadas'}`}
        />
      )}
    </>
  );
};

const RightProduct = ({
  accentColor = '#1a6fff',
  title,
  subtitle,
  price,
  priceSmall,
  priceColor = '#9b5cff',
  letter = 'P',
  image,
  promo,
  priceBefore,
  className,
}: {
  accentColor?: string;
  title: string;
  subtitle: ReactNode;
  price: string;
  priceSmall?: string;
  priceColor?: string;
  letter?: string;
  /** Logo del servicio (el mismo de la tarjeta del catálogo). Sin logo se
   * muestra la inicial como antes. */
  image?: string;
  /** Distintivo de rebaja: va en su propia línea, fuera del subtítulo
   * truncado (ahí quedaba cortado). */
  promo?: ReactNode;
  /** Precio regular tachado durante una rebaja. */
  priceBefore?: string;
  className?: string;
}) => (
  <div className={`frow transform transition-all duration-300 hover:-translate-y-1 hover:shadow-panel ${className ?? ''}`} style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
    <div
      className="w-[52px] h-[52px] rounded-xl flex items-center justify-center shrink-0 overflow-hidden"
      style={{
        background: `radial-gradient(circle at 50% 35%, ${accentColor}66, #0b0f17 75%)`,
        border: `1px solid ${accentColor}59`,
      }}
    >
      {image ? (
        <ServiceLogo src={image} alt="" accent={accentColor} className="w-[78%] h-[78%] object-contain" />
      ) : (
        <span style={{ color: accentColor, fontWeight: 800, fontSize: '1.05rem' }}>{letter}</span>
      )}
    </div>

    <div className="text-sm">
      <div className="font-semibold">{title}</div>
      <small className="mut truncate block max-w-[220px]">{subtitle}</small>
      {promo && <div className="mt-1">{promo}</div>}
    </div>

    <div className="text-right">
      {priceBefore && <small className="mut block line-through">{priceBefore}</small>}
      <div className="font-display font-bold text-xl" style={priceGlowStyle(priceColor)}>
        {price}
      </div>
      {priceSmall && <small className="mut">{priceSmall}</small>}
    </div>
  </div>
);

const HeroSection = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const handleNavScroll = (targetId: string, fallbackPath?: string) => {
    if (location.pathname === '/') {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (fallbackPath) navigate(fallbackPath);
      return;
    }

    navigate('/', { state: { scrollTo: targetId } });
  };

  const { products, loading } = useProducts();
  const topSellingIds = useTopSellingServiceIds(3);
  const { getPrice, getPriceWithoutPromo } = useResellerPrice();
  const { convertToVES, formatMoney } = useCurrency();

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);
  const timeLabel = useMemo(() => {
    const hours24 = now.getHours();
    const minutes = now.getMinutes().toString().padStart(2, '0');
    const period = hours24 >= 12 ? 'pm' : 'am';
    const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
    return `${hours12}:${minutes} ${period}`;
  }, [now]);

  const topProducts: Product[] = useMemo(() => {
    if (!products || products.length === 0) return [];
    // Primero los más vendidos de verdad (ranking de ventas recientes); si
    // hay menos de 3 con ventas, o el ranking no está disponible, se
    // completa con el orden de siempre: orden_prioridad y luego precio.
    const byId = new Map(products.map((p) => [p.id, p]));
    const bestSellers = (topSellingIds ?? [])
      .map((id) => byId.get(id))
      .filter((p): p is Product => Boolean(p));
    const picked = new Set(bestSellers.map((p) => p.id));
    const rest = products.filter((p) => !picked.has(p.id));
    rest.sort((a, b) => {
      const pa = a.orden_prioridad ?? 9999;
      const pb = b.orden_prioridad ?? 9999;
      if (pa !== pb) return (pa as number) - (pb as number);
      return a.price - b.price;
    });
    return [...bestSellers, ...rest].slice(0, 3);
  }, [products, topSellingIds]);

  return (
    <section id="tour-hero" className="relative pt-14 pb-8 sm:pt-24 sm:pb-12 overflow-hidden">
      <div className="container mx-auto px-4 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          {/* Left content */}
          <div className="md:col-span-7 max-w-2xl">
            <div className="inline-block mb-4 sm:mb-6">
              <span
                className="eyebrow inline-flex items-center gap-3"
                style={{
                  background: 'rgba(34,197,94,0.08)',
                  border: '1px solid rgba(34,197,94,0.16)',
                  boxShadow: '0 6px 20px rgba(34,197,94,0.06)',
                  color: '#5EE29A',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  fontWeight: 600,
                  lineHeight: '16.5px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.18em',
                  padding: '6px 14px',
                  borderRadius: 999,
                  overflow: 'visible'
                }}
              >
                <span style={{ width: 10, height: 10, borderRadius: 9999, background: '#22C55E', boxShadow: '0 0 8px rgba(34,197,94,0.26)', border: '1px solid rgba(255,255,255,0.06)' }} />
                ENTREGA VERIFICADA EN 20-30 MIN
              </span>
            </div>

            <h1 className="font-display font-bold text-4xl sm:text-5xl md:text-6xl lg:text-7xl leading-tight mb-4 sm:mb-6" style={{ letterSpacing: '-0.02em' }}>
              Tu catálogo
              <br />
              <span className="neon-text">digital</span> en Venezuela
            </h1>

            <p className="text-muted-foreground max-w-md text-sm md:text-base mb-6 sm:mb-8" style={{ fontSize: 16, lineHeight: 1.6 }}>
              Perfiles, combos y recargas con precio en dólares y su equivalente en bolívares del día. Pagas por tu canal de siempre, subes el comprobante y nosotros la verificación.
            </p>

            <div className="cta-row items-center mb-6 sm:mb-8">
              <button
                type="button"
                onClick={() => handleNavScroll('catalogo')}
                className="inline-flex items-center gap-3 px-6 py-3 rounded-xl gradient-neon text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity"
              >
                <Zap className="w-4 h-4" />
                Ver catálogo
              </button>

              <button
                type="button"
                onClick={() => handleNavScroll('how-it-works')}
                className="inline-flex items-center gap-3 px-6 py-3 rounded-xl border border-[rgba(255,255,255,0.06)] text-sm font-medium hover:bg-[rgba(255,255,255,0.02)] transition-colors"
              >
                Cómo funciona
              </button>

              {/* Opiniones verificadas, al lado de "Cómo funciona". */}
              <TestimonialsSection />
            </div>

            <div className="proof">
              <StoreStats />
              <Stat value="20–30 min" label="tiempo promedio de entrega" />
            </div>
          </div>

          {/* Destacados. En computadora, panel a la derecha de la portada.
              En celular, una fila que se desliza de lado (se asoma el
              siguiente) para no alargar la página con tres filas. */}
          <div className="md:col-span-5">
            <div className="feat glass p-4 md:p-6" style={{ borderRadius: 20 }}>
              <div className="feat-hd mb-1 md:mb-4">
                <div>
                  <small className="block text-xs font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Destacados de hoy</small>
                  <div className="hidden text-sm mut md:block">Lo que más se está vendiendo</div>
                </div>
                <div className="hidden mut text-xs md:block">{timeLabel}</div>
                <button
                  type="button"
                  onClick={() => handleNavScroll('catalogo')}
                  className="text-xs font-semibold text-[#98a1b3] md:hidden"
                >
                  Ver todo →
                </button>
              </div>

              <div className="-mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-col md:gap-3 md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden">
                {loading && (
                  <div className="mut">Cargando destacados...</div>
                )}

                {!loading && topProducts.length === 0 && (
                  <div className="mut">No hay productos disponibles</div>
                )}

                {!loading && topProducts.map((p) => {
                  const serviceName = p.group_name || p.name;
                  // Mismo color elegido en el inventario que usa la tarjeta del catálogo.
                  const styles = getServiceStyles(serviceName, p.color, p.secondary_color);
                  const displayPrice = getPrice(p.id, p.price);
                  const ves = convertToVES(displayPrice);
                  // Rebaja por tiempo limitado: tachado y "-X%" contra lo que
                  // quien mira pagaría sin la rebaja (misma regla que ProductCard).
                  const priceBeforePromo = getPriceWithoutPromo(p.id, p.price, p.promo_regular_price ?? null);
                  const onPromo = p.promo_regular_price != null && isPromoSaving(priceBeforePromo, displayPrice);
                  // color del precio usa el acento del servicio
                  const priceColor = styles.accent;
                  // la letra inicial
                  const letter = (serviceName || p.name || ' ')[0]?.toUpperCase() || 'P';

                  const planText = p.plan_type || p.description || '';

                  return (
                    <RightProduct
                      key={p.id}
                      className="min-w-[82%] snap-start md:min-w-0"
                      accentColor={styles.accent}
                      priceColor={priceColor}
                      letter={letter}
                      image={p.image && p.image !== '/placeholder.svg' ? p.image : undefined}
                      title={p.name}
                      subtitle={
                        <>
                          {planText}
                          {planText && p.badge && ' · '}
                          {p.badge && (
                            <span style={{ color: '#f5a623', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                              {p.badge}
                            </span>
                          )}
                        </>
                      }
                      promo={onPromo ? (
                        <PromoCountdownBadge
                          endsAt={p.promo_ends_at}
                          discountPercent={promoDiscountPercent(priceBeforePromo, displayPrice)}
                          showLabel={false}
                        />
                      ) : undefined}
                      priceBefore={onPromo ? `$${priceBeforePromo.toFixed(2)}` : undefined}
                      price={`$${displayPrice.toFixed(2)}`}
                      priceSmall={formatMoney(ves, 'VES')}
                    />
                  );
                })}
              </div>

              <div className="mt-4 hidden text-sm text-right md:block">
                <button
                  type="button"
                  onClick={() => handleNavScroll('catalogo')}
                  className="mut hover:underline transition-opacity"
                >
                  {loading ? 'Ver catálogo' : `Ver los ${products.length} productos`} →
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default HeroSection;
