import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ShoppingCart } from 'lucide-react';
import { useCart } from '@/hooks/useCart';
import { motion } from 'framer-motion';
import UserMenu from '@/components/UserMenu';
import { useResponsive } from '@/hooks/useResponsive';
import { supabase } from '@/integrations/supabase/client';
import logo from '@/assets/vortex-logo.png';

const NAV_LINKS: { label: string; to?: string; section?: string }[] = [
  { label: 'Inicio', to: '/' },
  { label: 'Catálogo', section: 'catalogo' },
  { label: 'Cómo funciona', section: 'como' },
  { label: 'Mi panel', to: '/dashboard' },
];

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

        setRateValue(
          Number.isFinite(parsed) && parsed > 0
            ? parsed.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            : null
        );
      } catch (error) {
        console.warn('[Header] Error cargando tasa', error);
        if (active) setRateValue(null);
      } finally {
        if (active) setRateLoading(false);
      }
    };

    loadRate();
    return () => { active = false; };
  }, []);

  const scrollToSection = (sectionId: string) => {
    if (typeof window === 'undefined') return;
    const target = document.getElementById(sectionId);
    if (!target) return;
    const top = target.getBoundingClientRect().top + window.scrollY - 90;
    window.scrollTo({ top, behavior: 'smooth' });
  };

  useEffect(() => {
    if (!pendingSectionId || location.pathname !== '/') return;
    scrollToSection(pendingSectionId);
    setPendingSectionId(null);
  }, [location.pathname, pendingSectionId]);

  const handleSectionClick = (sectionId: string) => {
    if (location.pathname === '/') {
      scrollToSection(sectionId);
      return;
    }
    setPendingSectionId(sectionId);
    navigate('/');
  };

  const navClass =
    'vx-focus whitespace-nowrap rounded-[10px] px-3 py-2 text-[13.5px] font-medium text-white/80 transition-colors duration-150 hover:bg-white/5 hover:text-white';

  return (
    <header
      className="fixed inset-x-0 top-0 z-50 h-[58px] border-b sm:h-[68px]"
      style={{ background: 'rgba(6,7,12,0.82)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)', borderColor: 'hsl(220 15% 20%)' }}
    >
      <div className="vx-wrap flex h-full items-center gap-3 sm:gap-5">
        <Link to="/" className="vx-focus flex flex-shrink-0 items-center gap-2">
          <img
            src={logo}
            alt="Vortex Streaming"
            width={30}
            height={30}
            className="h-[26px] w-[26px] rounded-[8px] object-contain sm:h-[30px] sm:w-[30px]"
          />
          <span className="font-display text-[14px] font-bold italic tracking-tight sm:text-[17px]">
            <span className="text-white">VORTEX</span>
            <span className="neon-text"> STREAMING</span>
          </span>
        </Link>

        <nav className="header-nav items-center gap-1" role="navigation" aria-label="Navegación principal">
          {NAV_LINKS.map(link =>
            link.to ? (
              <Link key={link.label} to={link.to} className={navClass}>{link.label}</Link>
            ) : (
              <button key={link.label} type="button" onClick={() => handleSectionClick(link.section!)} className={navClass}>
                {link.label}
              </button>
            )
          )}
        </nav>

        <div className="ml-auto flex flex-shrink-0 items-center gap-2">
          <div
            className="header-hide-label-below-1180 flex flex-col items-start whitespace-nowrap rounded-full border px-2.5 py-1 sm:px-3 sm:py-1.5"
            style={{ borderColor: 'rgba(224,181,92,0.28)', backgroundColor: 'rgba(224,181,92,0.07)' }}
            title="Tasa configurada por el administrador"
          >
            <span className="rate-label text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: 'rgba(224,181,92,0.6)' }}>
              Tasa hoy
            </span>
            <span className="font-display text-[11.5px] font-bold sm:text-[12.5px]" style={{ color: '#e0b55c' }}>
              {rateLoading || !rateValue ? '—' : `${rateValue} Bs.`}
            </span>
          </div>

          <Link
            to="/cart"
            aria-label="Carrito de compras"
            className="vx-focus relative flex h-[36px] w-[36px] items-center justify-center rounded-[10px] transition-colors duration-150 hover:bg-white/10 sm:h-[38px] sm:w-[38px]"
            style={{ background: 'var(--surface-3)', border: '1px solid hsl(220 15% 20%)' }}
          >
            <ShoppingCart className="h-[18px] w-[18px]" />
            {count > 0 && (
              <motion.span
                initial={shouldAnimateOnDevice ? { scale: 0 } : false}
                animate={shouldAnimateOnDevice ? { scale: 1 } : false}
                transition={shouldAnimateOnDevice ? { duration: 0.2, type: 'spring', stiffness: 300 } : { duration: 0 }}
                className="gradient-neon absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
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
