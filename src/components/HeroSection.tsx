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

const HeroSection = () => {
  const [featuredServices, setFeaturedServices] = useState<FeaturedServiceItem[]>([]);
  const [isLoadingFeatured, setIsLoadingFeatured] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const loadFeaturedServices = async () => {
      try {
        const { data, error } = await supabase.rpc('get_top_selling_services', {
          days_window: 7,
          limit_count: 3,
        });

        if (!isMounted) return;

        if (error) {
          console.error('[HeroSection] Error loading featured services:', error);
          setFeaturedServices([]);
          return;
        }

        setFeaturedServices((data as FeaturedServiceItem[] | null) ?? []);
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

  const hasFeaturedServices = featuredServices.length > 0;
  const showFeaturedPanel = !isLoadingFeatured && hasFeaturedServices;

  return (
    <section className="relative pt-24 pb-12 overflow-hidden">
      {/* Dot grid background */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.04] hidden md:block"
        style={{
          backgroundImage: 'radial-gradient(hsl(210 100% 55%) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />
      {/* Ambient glow */}
      <div className="absolute top-20 left-1/4 w-96 h-96 rounded-full bg-primary/5 blur-[120px] pointer-events-none hidden md:block" />
      <div className="absolute top-40 right-1/3 w-72 h-72 rounded-full bg-primary/3 blur-[100px] pointer-events-none hidden md:block" />

      <div className="container mx-auto px-4 relative z-10">
        <div
          className={`grid grid-cols-1 ${showFeaturedPanel || isLoadingFeatured ? 'lg:grid-cols-[1.08fr_0.92fr]' : 'lg:grid-cols-1'} lg:gap-12 lg:items-center`}
        >
          <div className="max-w-2xl w-full">
            <h1 className="font-display font-bold text-4xl md:text-5xl lg:text-6xl leading-tight mb-4">
              Tu centro de
              <br />
              <span className="neon-text">streaming</span> digital
            </h1>

            <p className="text-muted-foreground max-w-md text-sm md:text-base mb-8">
              Suscripciones de streaming, recargas de juegos y más.
              Entrega inmediata y precios competitivos.
            </p>

            <a
              href="#catalogo"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl gradient-neon text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity"
            >
              <Zap className="w-4 h-4" />
              Ver Tienda
            </a>
          </div>

          {(isLoadingFeatured || showFeaturedPanel) && (
            <div className="hidden lg:flex lg:justify-end">
              <div
                className="w-full max-w-[460px] rounded-[24px] border border-white/10 p-5"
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
                      const accentColor = getAccentColor(service.service_name);
                      const initial = (service.service_name ?? 'S').trim().charAt(0).toUpperCase();

                      return (
                        <a
                          key={`${service.service_name ?? 'service'}-${index}`}
                          href="/checkout"
                          className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 transition-colors hover:bg-white/10"
                        >
                          <div
                            className="flex h-[38px] w-[38px] items-center justify-center rounded-[11px] border border-white/10 text-sm font-semibold"
                            style={{ color: accentColor, backgroundColor: 'rgba(255,255,255,0.05)' }}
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
                          <p className="text-[17px] font-bold" style={{ color: accentColor }}>
                            {formatPrice(service.price)}
                          </p>
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default HeroSection;
