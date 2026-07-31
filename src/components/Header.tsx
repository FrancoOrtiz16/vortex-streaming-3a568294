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
    <header
      className="fixed top-0 left-0 right-0 z-50 border-b h-[58px] sm:h-[68px]"
      style={{ background: 'rgba(6,7,12,.82)', backdropFilter: 'blur(20px)', borderColor: 'hsl(220 15% 20%)' }}
    >
      <div className="container mx-auto px-2 sm:px-3 md:px-4 h-full flex items-center justify-between">
        <Link to="/" className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
          <img
            src={logo}
            alt="Vortex Streaming"
            width={30}
            height={30}
            className="w-[30px] h-[30px] rounded-[8px] object-contain"
          />
          <span className="font-display font-bold text-[15px] sm:text-[17px] tracking-tight italic will-change-transform">
            <span className="text-white">VORTEX</span>
            <span className="neon-text"> STREAMING</span>
          </span>
        </Link>

        <nav className="header-nav items-center gap-1 ml-6" role="navigation" aria-label="Main navigation">
          <Link
            to="/"
            className="px-3 py-2 rounded-[10px] text-[13.5px] font-medium text-white/80 transition-colors hover:bg-white/5 hover:text-white"
          >
            Inicio
          </Link>
          <button
            type="button"
            onClick={() => handleSectionClick('catalogo')}
            className="px-3 py-2 rounded-[10px] text-[13.5px] font-medium text-white/80 transition-colors hover:bg-white/5 hover:text-white"
          >
            Catálogo
          </button>
          <button
            type="button"
            onClick={() => handleSectionClick('como')}
            className="px-3 py-2 rounded-[10px] text-[13.5px] font-medium text-white/80 transition-colors hover:bg-white/5 hover:text-white"
          >
            Cómo funciona
          </button>
          <Link
            to="/dashboard"
            className="px-3 py-2 rounded-[10px] text-[13.5px] font-medium text-white/80 transition-colors hover:bg-white/5 hover:text-white"
          >
            Mi panel
          </Link>
        </nav>

        {/* Right actions */}
        <div className="flex items-center gap-2">
          <div
            className="min-w-[94px] flex flex-col items-start rounded-full border px-3 py-1.5 header-hide-label-below-1180"
            style={{ borderColor: 'rgba(224,181,92,0.28)', backgroundColor: 'rgba(224,181,92,0.07)' }}
          >
            <span className="text-[10px] uppercase tracking-[0.2em] font-semibold rate-label" style={{ color: 'rgba(224,181,92,0.6)' }}>
              TASA HOY
            </span>
            <span className="text-[12.5px] font-semibold" style={{ color: '#e0b55c' }}>
              {rateLoading || !rateValue ? '—' : `${rateValue} Bs.`}
            </span>
          </div>
          <Link
            to="/cart"
            aria-label="Carrito de compras"
            className="relative w-[38px] h-[38px] rounded-[10px] border border-white/10 bg-white/5 flex items-center justify-center hover:bg-white/10 transition-colors"
          >
            <ShoppingCart className="w-4 h-4" />
            {count > 0 && (
              <motion.span
                initial={shouldAnimateOnDevice ? { scale: 0 } : false}
                animate={shouldAnimateOnDevice ? { scale: 1 } : false}
                transition={shouldAnimateOnDevice ? { duration: 0.2, type: 'spring', stiffness: 300 } : { duration: 0 }}
                className="absolute -top-1 -right-1 min-w-[18px] h-4 rounded-full gradient-neon text-[10px] font-bold flex items-center justify-center px-1 text-white"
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
