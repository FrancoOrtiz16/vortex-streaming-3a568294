import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ShoppingCart } from 'lucide-react';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import { useAuth } from '@/hooks/useAuth';
import UserMenu from '@/components/UserMenu';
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
            <img src={logo} alt="Vortex Streaming" />
            <span>
              <span className="text-foreground">VORTEX</span>
              <span className="neon-text"> STREAMING</span>
            </span>
          </Link>
        </div>

        <nav className="nav hidden md:flex" aria-label="Main navigation">
          <button onClick={() => goToCategory('Streaming')}>Streaming</button>
          <button onClick={() => goToCategory('__gaming_topups__')}>Gaming</button>
          <button onClick={() => handleNavScroll('combos')}>Combos</button>
          <button onClick={() => handleNavScroll('how-it-works')}>
            Cómo funciona
          </button>
          <Link to={isReseller ? '/reseller' : '/dashboard'}>
            <button>Mi panel</button>
          </Link>
        </nav>
        <div className="hdr-r">
          <div
            className="rate rate-desktop"
            title="Tasa del día"
            style={{
              alignItems: 'center',
              gap: 12,
              padding: '8px 16px',
              borderRadius: 999,
              border: '1px solid rgba(224,181,92,0.18)',
              background: 'rgba(0,0,0,0)',
            }}
          >
            <small
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 10,
                color: 'rgba(224,181,92,0.6)',
                textTransform: 'uppercase',
                letterSpacing: '0.18em',
                flex: '0 0 auto',
              }}
            >
              TASA HOY
            </small>

            <div
              style={{
                fontFamily: 'Space Grotesk, sans-serif',
                fontSize: 12.5,
                color: '#E0B55C',
                fontWeight: 700,
                lineHeight: '18.75px',
              }}
            >
              {(!user || loadingRate) ? '--' : formatMoney(rate, 'VES')}
            </div>
          </div>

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

      <div className="hdr-rate-mobile" title="Tasa del día">
        <span className="hdr-rate-mobile-dot" />
        <small>TASA HOY</small>
        <b>{(!user || loadingRate) ? '--' : formatMoney(rate, 'VES')}</b>
      </div>
    </header>
  );
};

export default Header;
