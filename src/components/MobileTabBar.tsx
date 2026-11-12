import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Home, LayoutGrid, ShoppingCart, User } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useCart } from '@/hooks/useCart';
import { useAuth } from '@/hooks/useAuth';
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AccountMenuContent } from '@/components/UserMenu';
import CartDrawer from '@/components/shop/CartDrawer';

/**
 * Barra inferior para celular y tablet (hasta 1060 px). La monta Header, así
 * que está en todas las páginas con cabecera; en esos tamaños la cabecera
 * oculta su carrito y su menú de cuenta para no repetirlos.
 *
 * Va en un portal al <body> porque la cabecera tiene backdrop-filter, que
 * rompe position: fixed en sus hijos. El espacio para que el final de la
 * página no quede tapado lo da la clase `has-tabbar` en el <body>.
 */
const MobileTabBar = () => {
  const { count } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [cartOpen, setCartOpen] = useState(false);

  // Al cambiar de página se cierra el carrito lateral.
  useEffect(() => { setCartOpen(false); }, [pathname]);

  useEffect(() => {
    document.body.classList.add('has-tabbar');
    return () => document.body.classList.remove('has-tabbar');
  }, []);

  const goHome = () => {
    if (pathname === '/') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    navigate('/');
  };

  const goToCatalog = () => {
    if (pathname === '/') {
      document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    navigate('/', { state: { scrollTo: 'catalogo' } });
  };

  const accountActive = ['/dashboard', '/reseller', '/auth'].some((p) => pathname.startsWith(p));
  const item = (active: boolean) =>
    `relative flex h-[60px] flex-col items-center justify-center gap-[3px] text-[11px] font-medium outline-none transition-colors ${
      active ? 'text-[#5aaeff]' : 'text-[#98a1b3] hover:text-white'
    }`;

  return createPortal(
    <>
    <nav
      aria-label="Navegación móvil"
      className="mobile-tabbar fixed inset-x-0 bottom-0 z-[60] grid grid-cols-4 border-t border-[#1c2230] bg-[rgba(8,11,18,0.96)] pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-[14px] min-[1061px]:hidden"
    >
      <button type="button" onClick={goHome} className={item(pathname === '/')}>
        <Home className="h-[18px] w-[18px]" />
        Inicio
      </button>
      <button type="button" onClick={goToCatalog} className={item(false)}>
        <LayoutGrid className="h-[18px] w-[18px]" />
        Catálogo
      </button>
      {/* Abre el carrito lateral; en /cart ya se ve el carrito completo. */}
      <button
        type="button"
        id="tour-cart-link-mobile"
        aria-label="Carrito de compras"
        onClick={() => (pathname === '/cart' ? window.scrollTo({ top: 0, behavior: 'smooth' }) : setCartOpen(true))}
        className={item(pathname === '/cart' || cartOpen)}
      >
        <ShoppingCart className="h-[18px] w-[18px]" />
        Carrito
        {count > 0 && (
          <span className="absolute right-[calc(50%-22px)] top-1.5 min-w-[19px] rounded-full bg-[#1a8cff] px-[5px] text-center text-[11px] font-bold leading-[19px] text-white shadow-[0_0_0_3px_#04060b]">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>
      {user ? (
        // Con sesión: abre el mismo menú de cuenta que la cabecera
        // (perfil, panel, admin, cerrar sesión).
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={item(accountActive)}>
              <User className="h-[18px] w-[18px]" />
              Cuenta
            </button>
          </DropdownMenuTrigger>
          <AccountMenuContent side="top" align="end" />
        </DropdownMenu>
      ) : (
        <Link id="tour-login-link-mobile" to="/auth" aria-label="Iniciar sesión" className={item(accountActive)}>
          <User className="h-[18px] w-[18px]" />
          Cuenta
        </Link>
      )}
    </nav>
    <CartDrawer open={cartOpen} onOpenChange={setCartOpen} />
    </>,
    document.body,
  );
};

export default MobileTabBar;
