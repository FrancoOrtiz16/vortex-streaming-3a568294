import { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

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

const getAccentColor = (serviceName: string | null) => {
  const normalized = (serviceName ?? '').toLowerCase();

  if (normalized.includes('netflix')) return 'hsl(var(--primary))';
  if (normalized.includes('disney')) return 'hsl(var(--accent))';
  if (normalized.includes('spotify')) return 'hsl(142 70% 45%)';
  if (normalized.includes('amazon') || normalized.includes('prime')) return 'hsl(191 100% 45%)';
  if (normalized.includes('max')) return 'hsl(270 70% 63%)';

  return 'hsl(var(--primary))';
};

const getServiceStyles = (serviceName: string | null) => {
  const normalized = (serviceName ?? '').toLowerCase();

  if (normalized.includes('netflix')) {
    return {
      accent: '#e50914',
      border: 'rgba(229, 9, 20, 0.3)',
    };
  }
  if (normalized.includes('disney')) {
    return {
      accent: '#0063e5',
      border: 'rgba(0, 99, 229, 0.3)',
    };
  }
  if (normalized.includes('max')) {
    return {
      accent: '#5822b4',
      border: 'rgba(88, 34, 180, 0.3)',
    };
  }
  if (normalized.includes('paramount')) {
    return {
      accent: '#0066cc',
      border: 'rgba(0, 102, 204, 0.3)',
    };
  }
  if (normalized.includes('spotify')) {
    return {
      accent: '#1db954',
      border: 'rgba(29, 185, 84, 0.3)',
    };
  }
  if (normalized.includes('amazon') || normalized.includes('prime')) {
    return {
      accent: '#00a8e0',
      border: 'rgba(0, 168, 224, 0.3)',
    };
  }

  return {
    accent: 'hsl(var(--primary))',
    border: 'rgba(255,255,255,0.16)',
  };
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

const HeroSection = () => {
  const scrollToSection = (sectionId: string) => {
    if (typeof window === 'undefined') return;
    const target = document.getElementById(sectionId);
    if (!target) return;
    const offset = 90;
    const top = target.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo({ top, behavior: 'smooth' });
  };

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

  return (
    <section className="relative pt-24 pb-12 overflow-hidden" role="region" aria-label="Hero">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(60% 40% at 12% 0%, rgba(26,111,255,0.16), transparent 60%),radial-gradient(45% 35% at 92% 8%, rgba(139,92,246,0.10), transparent 65%),radial-gradient(50% 40% at 50% 100%, rgba(26,111,255,0.07), transparent 70%)',
        }}
      />

      <div className="container mx-auto px-4 relative z-10">
        <div
          className={`grid grid-cols-1 ${showFeaturedPanel || isLoadingFeatured ? 'lg:grid-cols-[1.08fr_0.92fr]' : 'lg:grid-cols-1'} lg:gap-12 lg:items-center`}
        >
          <div className="max-w-2xl w-full">
            <span
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[9px] font-semibold uppercase tracking-[0.28em] mb-4"
              style={{ border: '1px solid rgba(34,197,94,0.25)', background: 'rgba(34,197,94,0.08)', color: '#5ee29a' }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#22c55e', boxShadow: '0 0 8px #22c55e' }} />
              Entrega verificada en 20–30 min
            </span>

            <h1 className="font-display font-bold text-4xl md:text-5xl lg:text-6xl leading-[1.1] tracking-[-0.02em] mb-4">
              Tu centro de
              <br />
              <span className="neon-text">streaming</span> digital
            </h1>

            <p className="max-w-md text-[13px] md:text-[15px] leading-6 mb-8" style={{ color: 'hsl(220 10% 55%)' }}>
              Suscripciones de streaming, recargas de juegos y más.
              Entrega inmediata y precios competitivos.
            </p>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                onClick={() => scrollToSection('catalogo')}
                aria-label="Ver catálogo"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-[14px] gradient-neon text-primary-foreground font-semibold text-sm hover:opacity-90 transition-all duration-150 active:scale-95"
              >
                <Zap className="w-4 h-4" />
                Ver Tienda
              </button>
              <button
                onClick={() => scrollToSection('como')}
                aria-label="Cómo funciona"
                className="inline-flex items-center px-6 py-3 rounded-[14px] border font-semibold text-sm transition-colors duration-150 hover:bg-white/5"
                style={{ borderColor: 'hsl(220 15% 20%)', color: 'hsl(220 10% 92%)' }}
              >
                Cómo funciona
              </button>
            </div>

            <div className="flex flex-wrap gap-6 mt-6 pt-4" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div className="font-display font-bold text-base text-white">1.240+</div>
                <div className="text-[9px] uppercase tracking-[0.28em]" style={{ color: 'rgba(255,255,255,0.45)' }}>pedidos entregados</div>
              </div>
              <div>
                <div className="font-display font-bold text-base text-white">4.9/5</div>
                <div className="text-[9px] uppercase tracking-[0.28em]" style={{ color: 'rgba(255,255,255,0.45)' }}>86 opiniones verificadas</div>
              </div>
              <div>
                <div className="font-display font-bold text-base text-white">20–30 min</div>
                <div className="text-[9px] uppercase tracking-[0.28em]" style={{ color: 'rgba(255,255,255,0.45)' }}>entrega promedio</div>
              </div>
            </div>
          </div>

          {(isLoadingFeatured || showFeaturedPanel) && (
            <div className="hidden lg:flex lg:justify-end">
              <div
                className="w-full max-w-[460px] rounded-[24px] border border-white/10 p-5"
                role="complementary"
                aria-label="Destacados de hoy"
                style={{
                  background: 'linear-gradient(160deg, rgba(255,255,255,0.05), rgba(255,255,255,0.015))',
                }}
              >
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.28em] text-muted-foreground">
                  Destacados de hoy
                </p>
                <h2 className="mb-4 font-display text-[19px] font-bold text-foreground">
                  Lo que más se está vendiendo
                </h2>

                {isLoadingFeatured ? (
                  <div className="space-y-3">
                    {[0, 1, 2].map((index) => (
                      <div key={index} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3">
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
                  <div className="space-y-3">
                    {featuredServices.map((service, index) => {
                      const serviceStyles = getServiceStyles(service.service_name);
                      const accentColor = serviceStyles.accent;
                      const initial = (service.service_name ?? 'S').trim().charAt(0).toUpperCase();

                      return (
                        <a
                          key={`${service.service_name ?? 'service'}-${index}`}
                          href="/checkout"
                          className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 transition-colors hover:bg-white/10"
                        >
                          <div
                            className="flex h-[38px] w-[38px] items-center justify-center rounded-[11px] border border-white/10 text-sm font-semibold"
                            style={{ color: accentColor, borderColor: serviceStyles.border, backgroundColor: 'rgba(255,255,255,0.05)' }}
                          >
                            {initial}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[14px] font-semibold text-foreground">
                              {service.service_name || 'Servicio destacado'}
                            </p>
                            <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                              {service.plan_type || 'Plan'}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[17px] font-bold" style={{ color: accentColor }}>
                              {formatPrice(service.price)}
                            </p>
                            <p className="text-[8px]" style={{ color: 'rgba(255,255,255,0.45)' }}>
                              {formatBsPrice(service.price, usdVesRate)}
                            </p>
                          </div>
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Mobile featured panel: show a compact list under the hero on small screens */}
          {showFeaturedPanel && !isLoadingFeatured && (
            <div className="lg:hidden mt-6">
              <div className="space-y-3">
                {featuredServices.slice(0, 3).map((service, idx) => {
                  const serviceStyles = getServiceStyles(service.service_name);
                  const accentColor = serviceStyles.accent;
                  return (
                    <a
                      key={`mobile-featured-${idx}`}
                      href="/checkout"
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-3"
                    >
                      <div className="flex items-center gap-3">
                        <div className="h-[38px] w-[38px] rounded-[11px] flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.05)', border: serviceStyles.border, color: accentColor }}>
                          {((service.service_name ?? 'S').trim().charAt(0) || 'S').toUpperCase()}
                        </div>
                        <div>
                          <div className="font-semibold text-sm text-foreground">{service.service_name || 'Servicio destacado'}</div>
                          <div className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">{service.plan_type || 'Plan'}</div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold" style={{ color: accentColor }}>{formatPrice(service.price)}</div>
                        <div className="text-[11px]" style={{ color: 'rgba(255,255,255,0.45)' }}>{formatBsPrice(service.price, usdVesRate)}</div>
                      </div>
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default HeroSection;
