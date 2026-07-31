import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ShoppingCart } from 'lucide-react';
import { useCart } from '@/hooks/useCart';
import { motion } from 'framer-motion';
import UserMenu from '@/components/UserMenu';
import { useResponsive } from '@/hooks/useResponsive';
import { supabase } from '@/integrations/supabase/client';
import logo from '@/assets/vortex-logo.png';

const Header = () => {
  const { count } = useCart();
  const { shouldAnimateOnDevice } = useResponsive();
  const location = useLocation();
  const navigate = useNavigate();
  const [rateValue, setRateValue] = useState<string | null>(null);
  const [rateLoading, setRateLoading] = useState(true);
  const [pendingSectionId, setPendingSectionId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadRate = async () => {
      try {
        setRateLoading(true);
        const { data, error } = await supabase
          .from('app_settings' as any)
          .select('value')
          .eq('key', 'usd_ves_rate')
          .maybeSingle();

        if (!active) return;
        if (error) throw error;

        const rawValue = (data as { value?: unknown } | null)?.value;
        const parsed = typeof rawValue === 'number' ? rawValue : parseFloat(String(rawValue ?? ''));

        if (Number.isFinite(parsed) && parsed > 0) {
          setRateValue(parsed.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        } else {
          setRateValue(null);
        }
      } catch (error) {
        console.warn('[Header] Error cargando tasa', error);
        if (active) setRateValue(null);
      } finally {
        if (active) setRateLoading(false);
      }
    };

    loadRate();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!pendingSectionId || location.pathname !== '/') return;

    const target = document.getElementById(pendingSectionId);
    if (target) {
      const offset = 90;
      const top = target.getBoundingClientRect().top + window.scrollY - offset;
      window.scrollTo({ top, behavior: 'smooth' });
    }

    setPendingSectionId(null);
  }, [location.pathname, pendingSectionId]);

  const scrollToSection = (sectionId: string) => {
    if (typeof window === 'undefined') return;

    const target = document.getElementById(sectionId);
    if (!target) return;

    const offset = 90;
    const top = target.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo({ top, behavior: 'smooth' });
  };

  const handleSectionClick = (sectionId: string) => {
    if (location.pathname === '/') {
      scrollToSection(sectionId);
      return;
    }

    setPendingSectionId(sectionId);
    navigate('/');
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 border-b border-border" style={{ background: 'hsla(220, 20%, 6%, 0.85)', backdropFilter: 'blur(20px)' }}>
      <div className="container mx-auto px-2 sm:px-3 md:px-4 h-14 sm:h-16 flex items-center justify-between">
        {/* Logo responsivo */}
        <Link to="/" className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
          <img
            src={logo}
            alt="Vortex Streaming"
            width={32}
            height={32}
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-md object-contain"
          />
          <span className="font-display font-bold text-sm sm:text-base md:text-lg tracking-tight italic will-change-transform">
            <span className="text-foreground">VORTEX</span>
            <span className="neon-text"> STREAMING</span>
          </span>
        </Link>

        <nav className="hidden lg:flex items-center gap-1 ml-6">
          <Link
            to="/"
            className="px-3 py-2 rounded-[10px] text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-secondary/50 hover:text-foreground"
          >
            Inicio
          </Link>
          <button
            type="button"
            onClick={() => handleSectionClick('catalogo')}
            className="px-3 py-2 rounded-[10px] text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-secondary/50 hover:text-foreground"
          >
            Catálogo
          </button>
          <button
            type="button"
            onClick={() => handleSectionClick('como')}
            className="px-3 py-2 rounded-[10px] text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-secondary/50 hover:text-foreground"
          >
            Cómo funciona
          </button>
          <Link
            to="/dashboard"
            className="px-3 py-2 rounded-[10px] text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-secondary/50 hover:text-foreground"
          >
            Mi panel
          </Link>
        </nav>

        {/* Right actions */}
        <div className="flex items-center gap-1 sm:gap-2">
          <div
            className="hidden sm:flex min-w-[94px] flex-col items-start rounded-full border px-3 py-1.5"
            style={{ borderColor: 'hsl(var(--gold) / 0.28)', backgroundColor: 'hsl(var(--gold) / 0.07)' }}
          >
            <span className="text-[10px] uppercase tracking-[0.28em] font-semibold" style={{ color: 'hsl(var(--gold))' }}>
              TASA HOY
            </span>
            <span className="text-sm font-semibold" style={{ color: 'hsl(var(--gold))' }}>
              {rateLoading || !rateValue ? '—' : `${rateValue} Bs.`}
            </span>
          </div>
          <Link
            to="/cart"
            aria-label="Carrito de compras"
            className="relative p-1.5 sm:p-2 rounded-lg hover:bg-secondary transition-colors will-change-transform active:scale-95"
          >
            <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5" />
            {count > 0 && (
              <motion.span
                initial={shouldAnimateOnDevice ? { scale: 0 } : false}
                animate={shouldAnimateOnDevice ? { scale: 1 } : false}
                transition={shouldAnimateOnDevice ? { duration: 0.2, type: 'spring', stiffness: 300 } : { duration: 0 }}
                className="absolute -top-1 -right-1 w-4 h-4 sm:w-5 sm:h-5 rounded-full gradient-neon text-[0.5rem] sm:text-[10px] font-bold flex items-center justify-center text-primary-foreground"
              >
                {count > 99 ? '99+' : count}
              </motion.span>
            )}
          </Link>
          <UserMenu />
        </div>
      </div>
    </header>
  );
};

export default Header;
