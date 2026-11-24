import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ShoppingCart } from 'lucide-react';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import { useAuth } from '@/hooks/useAuth';
import UserMenu from '@/components/UserMenu';
import MobileTabBar, { MobileHeaderActions } from '@/components/MobileTabBar';
import { useResponsive } from '@/hooks/useResponsive';
import logo from '@/assets/vortex-logo.png';

const Header = () => {
  const { count } = useCart();
  const { shouldAnimateOnDevice } = useResponsive();
  const { rate, loadingRate, formatMoney } = useCurrency();
  const { user, isReseller } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleNavScroll = (targetId: string) => {
    // If we're already on the homepage, try to scroll to the element
    if (location.pathname === '/') {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }

    // Not on homepage: navigate to home and ask Index to scroll after mount
    navigate('/', { state: { scrollTo: targetId } });
  };

  // Atajos a una pestaña del catálogo: StandaloneCatalog lee `?cat=` y la
  // home hace scroll a la barra del catálogo (state.scrollTo, ver Index).
  // '__gaming_topups__' es la pestaña virtual de recargas de StandaloneCatalog.
  const goToCategory = (cat: string) => {
    navigate(`/?cat=${encodeURIComponent(cat)}`, { state: { scrollTo: 'catalogo-listado' } });
  };

  return (
    <header className="hdr">
        <div className="hdr-in">
        <div className="brand">
          <Link to="/" className="flex items-center gap-2">
            <img src={logo} alt="Vortex" />
            <span>
              <span className="text-foreground">VORTEX</span>
              <span className="neon-text brand-tag ml-[0.28em]" aria-hidden="true" />
            </span>
          </Link>
        </div>

        <nav className="nav hidden md:flex" aria-label="Main navigation">
          <button onClick={() => goToCategory('Streaming')}>Plataformas</button>
          <button onClick={() => goToCategory('__gaming_topups__')}>Gaming</button>
          <button onClick={() => handleNavScroll('how-it-works')}>
            Cómo funciona
          </button>
          <Link to={isReseller ? '/reseller' : '/dashboard'}>
            <button>Mi panel</button>
          </Link>
        </nav>
        {/* Celular y tablet: en el navegador, Carrito y Cuenta van aquí arriba
            (la barra del navegador puede estar abajo); en la app instalada,
            en la barra inferior. */}
        <MobileHeaderActions />
        <div className="hdr-r max-[1060px]:!hidden">
          <Link id="tour-cart-link" to="/cart" aria-label="Carrito de compras" className="relative p-2 rounded-lg hover:bg-secondary transition-colors text-foreground">
            <ShoppingCart className="w-5 h-5" />
            {count > 0 && (
              <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full gradient-neon text-[10px] font-bold flex items-center justify-center text-primary-foreground">
                {count > 99 ? '99+' : count}
              </span>
            )}
          </Link>

          <UserMenu />
        </div>
      </div>

      {/* Franja de la preview: tasa del día, entrega y horario de soporte. */}
      <div className="hdr-rate-mobile" title="Tasa del día">
        <span className="hdr-rate-item hdr-rate-gold">
          <span className="hdr-rate-mobile-dot" />
          <small>TASA HOY</small>
        </span>
        {loadingRate ? (
          <b className="inline-block h-3 w-28 animate-pulse rounded-full bg-white/10 align-middle" aria-label="Cargando tasa" />
        ) : (
          <b>{`1 USD = ${formatMoney(rate, 'VES')}`}</b>
        )}
        <span className="hdr-rate-item">Entrega <strong>20–30 min</strong></span>
        <span className="hdr-rate-item">Soporte <strong>9:00 am – 10:00 pm</strong></span>
      </div>

      <MobileTabBar />
    </header>
  );
};

export default Header;
