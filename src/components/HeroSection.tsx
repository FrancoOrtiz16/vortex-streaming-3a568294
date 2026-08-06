import { Zap } from 'lucide-react';
import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useProducts, Product } from '@/hooks/useProducts';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useCurrency } from '@/context/CurrencyContext';

const Stat = ({ value, label }: { value: string; label: string }) => (
  <div>
    <b className="disp">{value}</b>
    <small className="mut">{label}</small>
  </div>
);

const RightProduct = ({
  accentColor = '#1a6fff',
  title,
  subtitle,
  price,
  priceSmall,
  priceColor = '#9b5cff',
  letter = 'P',
  imageUrl,
}: {
  accentColor?: string;
  title: string;
  subtitle: string;
  price: string;
  priceSmall?: string;
  priceColor?: string;
  letter?: string;
  imageUrl?: string;
}) => (
  <div className="frow transform transition-all duration-300 hover:-translate-y-1 hover:shadow-panel" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
    <div
      className="w-9 h-9 rounded-md flex items-center justify-center overflow-hidden"
      style={{
        background: 'rgba(0,0,0,0.35)',
        border: `1px solid ${accentColor}33`,
        boxShadow: `0 6px 18px ${accentColor}22, 0 0 22px ${accentColor}33`,
        color: '#fff',
        fontWeight: 700,
      }}
    >
      {imageUrl ? (
        // product logo
        // eslint-disable-next-line jsx-a11y/img-redundant-alt
        <img src={imageUrl} alt={title + ' logo'} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      ) : (
        <span style={{ fontWeight: 800 }}>{letter}</span>
      )}
    </div>

    <div className="text-sm">
      <div className="font-semibold">{title}</div>
      <small className="mut truncate block max-w-[220px]">{subtitle}</small>
    </div>

    <div className="text-right">
      <div
        className="font-display font-bold text-lg"
        style={{
          color: priceColor,
          textShadow: `0 6px 18px ${priceColor}22`,
          WebkitTextStroke: '0.5px rgba(0,0,0,0.15)',
        }}
      >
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
  const { getPrice } = useResellerPrice();
  const { convertToVES, formatMoney } = useCurrency();

  const getServiceStyles = (serviceName: string) => {
    const key = String(serviceName || '').toLowerCase();
    if (key.includes('netflix')) return { background: 'linear-gradient(135deg, #1a0000, #2d0000)', accent: '#e50914' };
    if (key.includes('disney')) return { background: 'linear-gradient(135deg, #000b2e, #001a6e)', accent: '#0063e5' };
    if (key.includes('max')) return { background: 'linear-gradient(135deg, #0a0018, #1a0045)', accent: '#5822b4' };
    if (key.includes('prime') || key.includes('amazon')) return { background: 'linear-gradient(135deg, #001020, #002040)', accent: '#00a8e0' };
    return { background: 'linear-gradient(135deg, #07070f, #0d0d1a)', accent: '#1a6fff' };
  };

  const topProducts: Product[] = useMemo(() => {
    if (!products || products.length === 0) return [];
    // ordenar por orden_prioridad si existe, si no por precio ascendente
    const copy = [...products];
    copy.sort((a, b) => {
      const pa = a.orden_prioridad ?? 9999;
      const pb = b.orden_prioridad ?? 9999;
      if (pa !== pb) return (pa as number) - (pb as number);
      return a.price - b.price;
    });
    return copy.slice(0, 3);
  }, [products]);

  return (
    <section className="relative pt-14 pb-8 sm:pt-24 sm:pb-12 overflow-hidden">
      {/* Dot grid background */}
      <div className="absolute inset-0 pointer-events-none dot-grid hidden md:block" />

      {/* Ambient glows */}
      <div className="absolute -left-8 top-12 w-96 h-96 rounded-full bg-[rgba(10,120,255,0.08)] blur-[120px] pointer-events-none hidden md:block" />
      <div className="absolute right-28 top-24 w-72 h-72 rounded-full bg-[rgba(88,34,180,0.06)] blur-[100px] pointer-events-none hidden md:block" />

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
              Tu centro de
              <br />
              <span className="neon-text">streaming</span> digital
            </h1>

            <p className="text-muted-foreground max-w-md text-sm md:text-base mb-6 sm:mb-8" style={{ fontSize: 16, lineHeight: 1.6 }}>
              Perfiles, combos y recargas con precio en dólares y su equivalente en bolívares del día. Pagas por tu canal de siempre, subes el comprobante y nosotros la verificación.
            </p>

            <div className="cta-row mb-6 sm:mb-8">
              <a
                href="/catalog"
                className="inline-flex items-center gap-3 px-6 py-3 rounded-xl gradient-neon text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity"
              >
                <Zap className="w-4 h-4" />
                Ver catálogo
              </a>

              <button
                type="button"
                onClick={() => handleNavScroll('how-it-works')}
                className="inline-flex items-center gap-3 px-6 py-3 rounded-xl border border-[rgba(255,255,255,0.06)] text-sm font-medium hover:bg-[rgba(255,255,255,0.02)] transition-colors"
              >
                Cómo funciona
              </button>
            </div>

            <div className="proof">
              <Stat value="1.240+" label="pedidos entregados" />
              <Stat value="4.9/5" label="86 opiniones verificadas" />
              <Stat value="20–30 min" label="tiempo promedio de entrega" />
            </div>
          </div>

          {/* Right panel (destacados) */}
          <div className="hidden md:block md:col-span-5">
            <div className="feat glass p-6" style={{ borderRadius: 20 }}>
              <div className="feat-hd mb-4">
                <div>
                  <small className="eyebrow">DESTACADOS DE HOY</small>
                  <div className="text-sm mut">Lo que más se está vendiendo</div>
                </div>
                <div className="mut text-xs">9:00 am</div>
              </div>

              <div className="flex flex-col gap-3">
                {loading && (
                  <div className="mut">Cargando destacados...</div>
                )}

                {!loading && topProducts.length === 0 && (
                  <div className="mut">No hay productos disponibles</div>
                )}

                {!loading && topProducts.map((p) => {
                  const serviceName = p.group_name || p.name;
                  const styles = getServiceStyles(serviceName);
                  const displayPrice = getPrice(p.id, p.price);
                  const ves = convertToVES(displayPrice);
                  // color del precio usa el acento del servicio
                  const priceColor = styles.accent;
                  // la letra inicial
                  const letter = (serviceName || p.name || ' ')[0]?.toUpperCase() || 'P';

                  return (
                    <RightProduct
                      key={p.id}
                      accentColor={styles.accent}
                      priceColor={priceColor}
                      letter={letter}
                      imageUrl={p.image}
                      title={p.name}
                      subtitle={p.badge ? `${p.badge}` : (p.description || '')}
                      price={`$${displayPrice.toFixed(2)}`}
                      priceSmall={formatMoney(ves, 'VES')}
                    />
                  );
                })}
              </div>

              <div className="mt-4 text-sm text-right">
                <a href="/catalog" className="mut hover:underline">Ver los 11 productos →</a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default HeroSection;
