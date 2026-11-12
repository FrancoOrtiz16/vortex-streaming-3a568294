import { Home, LayoutGrid, ShoppingCart, User } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useCart } from '@/hooks/useCart';
import { useAuth } from '@/hooks/useAuth';

/**
 * Barra inferior para celular y tablet (hasta 1060 px), como en el diseño
 * aprobado. Va acompañada de un espaciador para que el final de la página no
 * quede tapado. Solo se usa en la home (y su demo de reseller).
 */
const MobileTabBar = () => {
  const { count } = useCart();
  const { user, isReseller } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const goToCatalog = () => {
    if (location.pathname === '/') {
      document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    navigate('/', { state: { scrollTo: 'catalogo' } });
  };

  const item = 'relative flex h-[60px] flex-col items-center justify-center gap-[3px] text-[11px] font-medium text-[#98a1b3]';

  return (
    <>
      <div className="h-[calc(60px+env(safe-area-inset-bottom,0px))] min-[1061px]:hidden" aria-hidden="true" />
      <nav
        aria-label="Navegación móvil"
        className="fixed inset-x-0 bottom-0 z-[60] grid grid-cols-4 border-t border-[#1c2230] bg-[rgba(8,11,18,0.96)] pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-[14px] min-[1061px]:hidden"
      >
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className={`${item} text-[#5aaeff]`}>
          <Home className="h-[18px] w-[18px]" />
          Inicio
        </button>
        <button type="button" onClick={goToCatalog} className={item}>
          <LayoutGrid className="h-[18px] w-[18px]" />
          Catálogo
        </button>
        <Link to="/cart" className={item}>
          <ShoppingCart className="h-[18px] w-[18px]" />
          Carrito
          {count > 0 && (
            <span className="absolute right-[calc(50%-22px)] top-1.5 min-w-[19px] rounded-full bg-[#1a8cff] px-[5px] text-center text-[11px] font-bold leading-[19px] text-white shadow-[0_0_0_3px_#04060b]">
              {count > 99 ? '99+' : count}
            </span>
          )}
        </Link>
        <Link to={user ? (isReseller ? '/reseller' : '/dashboard') : '/auth'} className={item}>
          <User className="h-[18px] w-[18px]" />
          Cuenta
        </Link>
      </nav>
    </>
  );
};

export default MobileTabBar;
