import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BadgePercent, Home, Shield, ShoppingCart, User } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useCart } from '@/hooks/useCart';
import { useAuth } from '@/hooks/useAuth';
import CartDrawer from '@/components/shop/CartDrawer';

/**
 * Barra inferior para celular y tablet (hasta 1060 px), solo en la app
 * instalada; en el navegador la navegación va arriba (MobileHeaderActions).
 * La monta Header, así que está en todas las páginas con cabecera; en esos
 * tamaños la cabecera oculta su carrito y su menú de cuenta de escritorio.
 *
 * Va en un portal al <body> porque la cabecera tiene backdrop-filter, que
 * rompe position: fixed en sus hijos. El espacio para que el final de la
 * página no quede tapado lo da la clase `has-tabbar` en el <body>.
 */
/**
 * ¿Se está usando como app instalada (sin barra de dirección)? Ahí la
 * navegación va en la barra inferior, como una app. En el navegador del
 * celular la barra del propio navegador puede estar abajo (Safari en iPhone,
 * Chrome con la dirección abajo) y no hay forma fiable de saberlo, así que
 * Carrito y Cuenta van arriba, en la cabecera, y abajo no se apila nada.
 */
export function useIsInstalledApp() {
  const [installed, setInstalled] = useState(() =>
    typeof window !== 'undefined' && (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    ),
  );
  useEffect(() => {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onChange = () => setInstalled(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return installed;
}

/** Destinos de Cuenta y de la sección propia de cada tipo de cuenta. */
function useAccountTargets() {
  const { user, isAdmin, isReseller } = useAuth();
  // "Cuenta" lleva directo al panel de cada uno (ahí está "Cerrar sesión").
  const accountPath = !user ? '/auth' : isReseller ? '/reseller' : '/dashboard';
  // Sección propia según el tipo de cuenta: admin → panel de admin,
  // reseller → comparativa de precios. Un cliente común no tiene otra.
  const extra = !user
    ? null
    : isAdmin
      ? { to: '/admin-access', label: 'Admin', Icon: Shield }
      : isReseller
        ? { to: '/reseller/precios', label: 'Precios', Icon: BadgePercent }
        : null;
  return { user, accountPath, extra };
}

/**
 * Navegador del celular/tablet: Carrito, sección propia y Cuenta como íconos
 * en la cabecera (la barra del navegador queda sola abajo).
 */
export const MobileHeaderActions = () => {
  const installed = useIsInstalledApp();
  const { count } = useCart();
  const { pathname } = useLocation();
  const { user, accountPath, extra } = useAccountTargets();
  const [cartOpen, setCartOpen] = useState(false);

  useEffect(() => { setCartOpen(false); }, [pathname]);

  if (installed) return null;

  const btn = (active: boolean) =>
    `relative grid h-10 w-10 place-items-center rounded-[12px] border transition-colors ${
      active ? 'border-[#1a8cff]/50 bg-[#1a8cff]/[0.1] text-[#5aaeff]' : 'border-[#283042] bg-white/[0.03] text-[#cbd5e1] hover:text-white'
    }`;

  return (
    <div className="ml-auto flex items-center gap-1.5 min-[1061px]:hidden">
      {extra && (
        <Link to={extra.to} aria-label={extra.label} className={btn(pathname.startsWith(extra.to))}>
          <extra.Icon className="h-[18px] w-[18px]" />
        </Link>
      )}
      <button
        type="button"
        id="tour-cart-link-mobile"
        aria-label="Carrito de compras"
        onClick={() => (pathname === '/cart' ? window.scrollTo({ top: 0, behavior: 'smooth' }) : setCartOpen(true))}
        className={btn(pathname === '/cart' || cartOpen)}
      >
        <ShoppingCart className="h-[18px] w-[18px]" />
        {count > 0 && (
          <span className="absolute -right-1.5 -top-1.5 min-w-[19px] rounded-full bg-[#1a8cff] px-[5px] text-center text-[11px] font-bold leading-[19px] text-white shadow-[0_0_0_2px_#04060b]">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>
      <Link
        id={user ? undefined : 'tour-login-link-mobile'}
        to={accountPath}
        aria-label={user ? 'Mi cuenta' : 'Iniciar sesión'}
        className={btn(pathname === '/auth' || pathname === '/dashboard' || pathname === '/profile' || pathname === '/reseller')}
      >
        <User className="h-[18px] w-[18px]" />
      </Link>
      <CartDrawer open={cartOpen} onOpenChange={setCartOpen} />
    </div>
  );
};

const MobileTabBar = () => {
  const installed = useIsInstalledApp();
  const { count } = useCart();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [cartOpen, setCartOpen] = useState(false);
  const { user, accountPath, extra } = useAccountTargets();

  // Al cambiar de página se cierra el carrito lateral.
  useEffect(() => { setCartOpen(false); }, [pathname]);

  // Solo en la app instalada: espacio al final de la página y valor para lo
  // que flota abajo (WhatsApp, cookies).
  useEffect(() => {
    if (!installed) return;
    document.body.classList.add('has-tabbar');
    const root = document.documentElement;
    const mq = window.matchMedia('(max-width: 1060px)');
    const apply = () => {
      root.style.setProperty('--tabbar-space', mq.matches ? 'calc(60px + env(safe-area-inset-bottom, 0px))' : '0px');
    };
    apply();
    mq.addEventListener?.('change', apply);
    return () => {
      document.body.classList.remove('has-tabbar');
      mq.removeEventListener?.('change', apply);
      root.style.setProperty('--tabbar-space', '0px');
    };
  }, [installed]);

  const goHome = () => {
    if (pathname === '/') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    navigate('/');
  };

  const accountActive = pathname === '/auth' || pathname === '/dashboard' || pathname === '/profile' || pathname === '/reseller';
  const item = (active: boolean) =>
    `relative flex h-[60px] flex-col items-center justify-center gap-[3px] text-[11px] font-medium outline-none transition-colors ${
      active ? 'text-[#5aaeff]' : 'text-[#98a1b3] hover:text-white'
    }`;

  if (!installed) return null;

  return createPortal(
    <>
    <nav
      aria-label="Navegación móvil"
      className={`mobile-tabbar fixed inset-x-0 bottom-0 z-[60] grid ${extra ? 'grid-cols-4' : 'grid-cols-3'} border-t border-[#1c2230] bg-[rgba(8,11,18,0.96)] pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-[14px] min-[1061px]:hidden`}
    >
      <button type="button" onClick={goHome} className={item(pathname === '/')}>
        <Home className="h-[18px] w-[18px]" />
        Inicio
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
      {extra && (
        <Link to={extra.to} className={item(pathname.startsWith(extra.to))}>
          <extra.Icon className="h-[18px] w-[18px]" />
          {extra.label}
        </Link>
      )}
      <Link
        id={user ? undefined : 'tour-login-link-mobile'}
        to={accountPath}
        aria-label={user ? 'Mi cuenta' : 'Iniciar sesión'}
        className={item(accountActive)}
      >
        <User className="h-[18px] w-[18px]" />
        Cuenta
      </Link>
    </nav>
    <CartDrawer open={cartOpen} onOpenChange={setCartOpen} />
    </>,
    document.body,
  );
};

export default MobileTabBar;
