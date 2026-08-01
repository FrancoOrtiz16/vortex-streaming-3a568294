import { useEffect, useState } from 'react';
import { Zap, Clock, ArrowRight } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { getServiceSkin } from '@/lib/storeTheme';

interface FeaturedServiceItem {
  service_name: string | null;
  plan_type: string | null;
  price: number | null;
}

const formatPrice = (value: number | null | undefined) => {
  const safeValue = Number(value ?? 0);
  return `$${safeValue.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const formatBsPrice = (value: number | null | undefined, rate: number | null) => {
  const safeValue = Number(value ?? 0);
  const safeRate = Number(rate ?? 0);

  if (!Number.isFinite(safeValue) || !Number.isFinite(safeRate) || safeRate <= 0) {
    return '—';
  }

  return `${(safeValue * safeRate).toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} Bs.`;
};

const scrollToSection = (sectionId: string) => {
  if (typeof window === 'undefined') return;
  const target = document.getElementById(sectionId);
  if (!target) return;
  const offset = 90;
  const top = target.getBoundingClientRect().top + window.scrollY - offset;
  window.scrollTo({ top, behavior: 'smooth' });
};

const HeroSection = () => {
  const [featuredServices, setFeaturedServices] = useState<FeaturedServiceItem[]>([]);
  const [isLoadingFeatured, setIsLoadingFeatured] = useState(true);
  const [usdVesRate, setUsdVesRate] = useState<number | null>(null);

  useEffect(() => {
    let isMounted = true;

    const loadFeaturedServices = async () => {
      try {
        const { data, error } = await (supabase as any).rpc('get_top_selling_services', {
          days_window: 7,
          limit_count: 3,
        });

        if (!isMounted) return;

        if (error) {
          console.error('[HeroSection] Error loading featured services:', error);
          setFeaturedServices([]);
          return;
        }

        const featuredPayload = (data as unknown) as FeaturedServiceItem[] | null;
        setFeaturedServices(featuredPayload ?? []);
      } catch (error) {
        if (isMounted) {
          console.error('[HeroSection] Error loading featured services:', error);
          setFeaturedServices([]);
        }
      } finally {
        if (isMounted) {
          setIsLoadingFeatured(false);
        }
      }
    };

    void loadFeaturedServices();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    const loadUsdVesRate = async () => {
      try {
        const { data, error } = await (supabase.from('app_settings' as any) as any)
          .select('value')
          .eq('key', 'usd_ves_rate')
          .maybeSingle();

        if (!isMounted) return;

        if (error) {
          console.error('[HeroSection] Error loading USD/VES rate:', error);
          setUsdVesRate(null);
          return;
        }

        const parsedRate = Number(data?.value ?? 0);
        setUsdVesRate(Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : null);
      } catch (error) {
        if (isMounted) {
          console.error('[HeroSection] Error loading USD/VES rate:', error);
          setUsdVesRate(null);
        }
      }
    };

    void loadUsdVesRate();

    return () => {
      isMounted = false;
    };
  }, []);

  const hasFeaturedServices = featuredServices.length > 0;
  const showFeaturedPanel = !isLoadingFeatured && hasFeaturedServices;
  const twoColumns = showFeaturedPanel || isLoadingFeatured;

  const renderFeaturedRow = (service: FeaturedServiceItem, index: number) => {
    const skin = getServiceSkin(service.service_name ?? '');
    const initial = (service.service_name ?? 'S').trim().charAt(0).toUpperCase() || 'S';

    return (
      <button
        key={`${service.service_name ?? 'service'}-${index}`}
        type="button"
        onClick={() => scrollToSection('catalogo')}
        className="grid w-full grid-cols-[38px_minmax(0,1fr)_auto] items-center gap-3.5 rounded-[16px] p-3.5 text-left transition-colors duration-150 hover:border-[rgba(26,111,255,0.45)] hover:bg-[rgba(26,111,255,0.06)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
        style={{ background: 'rgba(3,3,3,0.45)', border: '1px solid rgba(255,255,255,0.06)' }}
      >
        <span
          className="flex h-[38px] w-[38px] items-center justify-center rounded-[11px] font-display text-[15px] font-bold"
          style={{ background: 'rgba(255,255,255,0.05)', border: `1px solid ${skin.border}`, color: skin.accent }}
        >
          {initial}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold text-white">
            {service.service_name || 'Servicio destacado'}
          </span>
          <span className="mt-0.5 block truncate text-[11px]" style={{ color: 'rgba(255,255,255,0.45)' }}>
            {service.plan_type || 'Plan'}
          </span>
        </span>
        <span className="text-right">
          <span className="block font-display text-[17px] font-bold leading-tight" style={{ color: skin.accent }}>
            {formatPrice(service.price)}
          </span>
          <span className="mt-0.5 block text-[10.5px]" style={{ color: 'rgba(255,255,255,0.45)' }}>
            {formatBsPrice(service.price, usdVesRate)}
          </span>
        </span>
      </button>
    );
  };

  return (
    <section className="relative overflow-hidden pb-8 pt-[86px] sm:pt-[104px]" role="region" aria-label="Hero">
      <div className="vx-wrap relative z-10">
        <div className={`grid grid-cols-1 gap-8 ${twoColumns ? 'lg:grid-cols-[1.08fr_0.92fr]' : 'lg:max-w-[820px] lg:grid-cols-1'} lg:items-center lg:gap-12`}>
          <div className="w-full min-w-0">
            <span
              className="mb-5 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em]"
              style={{ border: '1px solid rgba(34,197,94,0.25)', background: 'rgba(34,197,94,0.08)', color: '#5ee29a' }}
            >
              <span className="h-[7px] w-[7px] rounded-full" style={{ background: '#22c55e', boxShadow: '0 0 10px #22c55e' }} />
              Entrega verificada en 20–30 min
            </span>

            <h1
              className="font-display font-bold text-white"
              style={{ fontSize: 'clamp(2.05rem, 4.4vw, 3.9rem)', lineHeight: 1.15, letterSpacing: '-0.02em' }}
            >
              Tu centro de
              <br />
              <span className="neon-text">streaming</span> digital
            </h1>

            <p
              className="mb-7 mt-[18px] text-[14.5px] leading-[1.6] md:text-[16.5px]"
              style={{ color: 'hsl(220 10% 55%)', maxWidth: twoColumns ? '46ch' : '60ch' }}
            >
              Perfiles, combos y recargas con precio en dólares y su equivalente en bolívares del día.
              Pagas por tu canal de siempre, subes el comprobante y nosotros verificamos.
            </p>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                onClick={() => scrollToSection('catalogo')}
                aria-label="Ver catálogo"
                className="gradient-neon inline-flex items-center justify-center gap-2 rounded-[14px] px-6 py-3 text-sm font-semibold text-primary-foreground transition-all duration-150 hover:opacity-90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
              >
                <Zap className="h-4 w-4" />
                Ver catálogo
              </button>
              <button
                onClick={() => scrollToSection('como')}
                aria-label="Cómo funciona"
                className="inline-flex items-center justify-center rounded-[14px] border px-6 py-3 text-sm font-semibold transition-colors duration-150 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
                style={{ borderColor: 'hsl(220 15% 20%)', color: 'hsl(220 10% 92%)' }}
              >
                Cómo funciona
              </button>
            </div>

            <div className="mt-7 flex flex-wrap gap-x-8 gap-y-4 pt-5" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div className="font-display text-[17px] font-bold text-white md:text-[21px]">1.240+</div>
                <div className="text-[10px] md:text-[11.5px]" style={{ color: 'rgba(255,255,255,0.45)' }}>pedidos entregados</div>
              </div>
              <div>
                <div className="font-display text-[17px] font-bold text-white md:text-[21px]">4.9/5</div>
                <div className="text-[10px] md:text-[11.5px]" style={{ color: 'rgba(255,255,255,0.45)' }}>86 opiniones verificadas</div>
              </div>
              <div>
                <div className="font-display text-[17px] font-bold text-white md:text-[21px]">20–30 min</div>
                <div className="text-[10px] md:text-[11.5px]" style={{ color: 'rgba(255,255,255,0.45)' }}>entrega promedio</div>
              </div>
            </div>
          </div>

          {twoColumns && (
            <div className="min-w-0 lg:flex lg:justify-end">
              <div
                className="flex w-full flex-col gap-2.5 rounded-[24px] p-5 lg:max-w-[460px]"
                role="complementary"
                aria-label="Destacados de hoy"
                style={{
                  border: '1px solid hsl(220 15% 20%)',
                  background: 'linear-gradient(160deg, rgba(255,255,255,0.05), rgba(255,255,255,0.015))',
                }}
              >
                <div className="mb-0.5 flex items-baseline justify-between gap-3">
                  <div className="min-w-0">
                    <p className="vx-eyebrow">Destacados de hoy</p>
                    <h2 className="mt-1.5 font-display text-[19px] font-bold leading-[1.15] tracking-[-0.02em] text-white">
                      Lo que más se está vendiendo
                    </h2>
                  </div>
                  <span className="flex flex-shrink-0 items-center gap-1.5 text-[11px]" style={{ color: 'rgba(255,255,255,0.45)' }}>
                    <Clock size={12} />
                    7 días
                  </span>
                </div>

                {isLoadingFeatured ? (
                  <div className="space-y-2.5">
                    {[0, 1, 2].map((index) => (
                      <div key={index} className="flex items-center gap-3 rounded-[16px] border border-white/10 bg-white/5 p-3.5">
                        <div className="h-[38px] w-[38px] animate-pulse rounded-[11px] bg-white/10" />
                        <div className="flex-1 space-y-2">
                          <div className="h-3 w-24 animate-pulse rounded-full bg-white/10" />
                          <div className="h-2.5 w-16 animate-pulse rounded-full bg-white/10" />
                        </div>
                        <div className="h-3 w-12 animate-pulse rounded-full bg-white/10" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2.5">{featuredServices.map(renderFeaturedRow)}</div>
                )}

                <button
                  type="button"
                  onClick={() => scrollToSection('catalogo')}
                  className="mt-0.5 inline-flex w-full items-center justify-center gap-2 rounded-[11px] py-2.5 text-[12.5px] font-semibold text-white/80 transition-colors duration-150 hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Ver todo el catálogo
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default HeroSection;
