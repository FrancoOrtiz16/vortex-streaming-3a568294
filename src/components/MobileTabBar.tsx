import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BadgePercent, Home, Shield, ShoppingCart, User } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useCart } from '@/hooks/useCart';
import { useAuth } from '@/hooks/useAuth';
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
  const { user, isAdmin, isReseller } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [cartOpen, setCartOpen] = useState(false);

  // Al cambiar de página se cierra el carrito lateral.
  useEffect(() => { setCartOpen(false); }, [pathname]);

  useEffect(() => {
    document.body.classList.add('has-tabbar');
    return () => document.body.classList.remove('has-tabbar');
  }, []);

  // Barra inteligente según el navegador:
  // - App instalada (sin barra de dirección): siempre visible.
  // - Navegador (dirección arriba o abajo): se esconde al bajar por la página,
  //   como la propia barra del navegador, y vuelve al subir, cerca del
  //   principio o al llegar al final. Así no quedan dos barras apiladas.
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) return;
    let lastY = window.scrollY;
    const update = () => {
      const y = Math.max(0, window.scrollY);
      const delta = y - lastY;
      const nearTop = y < 80;
      const nearBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 120;
      if (nearTop || nearBottom) setHidden(false);
      else if (delta > 10) setHidden(true);
      else if (delta < -10) setHidden(false);
      if (Math.abs(delta) > 10 || nearTop || nearBottom) lastY = y;
    };
    // Cálculo liviano y setHidden no re-renderiza si no cambia: se corre
    // directo en cada evento de scroll.
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  // Cambiar de página o abrir el carrito vuelve a mostrarla.
  useEffect(() => { setHidden(false); }, [pathname, cartOpen]);

  // Lo que flota abajo (WhatsApp, cookies) sube y baja con la barra.
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(max-width: 1060px)');
    const apply = () => {
      root.style.setProperty(
        '--tabbar-space',
        mq.matches && !hidden ? 'calc(60px + env(safe-area-inset-bottom, 0px))' : '0px',
      );
    };
    apply();
    mq.addEventListener?.('change', apply);
    return () => {
      mq.removeEventListener?.('change', apply);
      root.style.setProperty('--tabbar-space', '0px');
    };
  }, [hidden]);

  const goHome = () => {
    if (pathname === '/') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    navigate('/');
  };

  // "Cuenta" lleva directo al panel de cada uno (ahí está "Cerrar sesión").
  const accountPath = !user ? '/auth' : isReseller ? '/reseller' : '/dashboard';
  // Sección propia según el tipo de cuenta: admin → panel de admin,
  // reseller → comparativa de precios. Un cliente común no tiene otra, así
  // que la barra queda en 3 botones. (El catálogo ya está en "Inicio".)
  const extra = !user
    ? null
    : isAdmin
      ? { to: '/admin-access', label: 'Admin', Icon: Shield }
      : isReseller
        ? { to: '/reseller/precios', label: 'Precios', Icon: BadgePercent }
        : null;

  const accountActive = pathname === '/auth' || pathname === '/dashboard' || pathname === '/profile' || pathname === '/reseller';
  const item = (active: boolean) =>
    `relative flex h-[60px] flex-col items-center justify-center gap-[3px] text-[11px] font-medium outline-none transition-colors ${
      active ? 'text-[#5aaeff]' : 'text-[#98a1b3] hover:text-white'
    }`;

  return createPortal(
    <>
    <nav
      aria-label="Navegación móvil"
      className={`mobile-tabbar fixed inset-x-0 bottom-0 z-[60] grid ${extra ? 'grid-cols-4' : 'grid-cols-3'} border-t border-[#1c2230] bg-[rgba(8,11,18,0.96)] pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-[14px] transition-transform duration-300 ease-out will-change-transform min-[1061px]:hidden ${hidden ? 'translate-y-[calc(100%+2px)]' : 'translate-y-0'}`}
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
