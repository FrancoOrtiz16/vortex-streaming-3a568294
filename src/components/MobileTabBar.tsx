import { Link, useLocation } from 'react-router-dom';
import { Store, ShoppingCart, User } from 'lucide-react';
import { useCart } from '@/hooks/useCart';

const NEON = 'hsl(210 100% 55%)';

const MobileTabBar = () => {
  const { count } = useCart();
  const location = useLocation();

  const items = [
    { to: '/', label: 'Tienda', Icon: Store, badge: 0 },
    { to: '/cart', label: 'Carrito', Icon: ShoppingCart, badge: count },
    { to: '/dashboard', label: 'Mi panel', Icon: User, badge: 0 },
  ];

  return (
    <nav
      aria-label="Navegación principal"
      className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-3 md:hidden"
      style={{
        height: 'calc(64px + env(safe-area-inset-bottom))',
        paddingBottom: 'env(safe-area-inset-bottom)',
        background: 'rgba(6,7,12,.94)',
        backdropFilter: 'blur(16px)',
        borderTop: '1px solid rgba(255,255,255,.06)',
      }}
    >
      {items.map(({ to, label, Icon, badge }) => {
        const active = location.pathname === to;
        return (
          <Link
            key={to}
            to={to}
            aria-current={active ? 'page' : undefined}
            className="relative flex flex-col items-center justify-center gap-1 transition-colors duration-150"
            style={{ color: active ? NEON : 'hsl(220 10% 55%)' }}
          >
            <span className="relative">
              <Icon size={19} strokeWidth={2} />
              {badge > 0 && (
                <span
                  className="absolute -top-1.5 -right-2 flex h-[16px] min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold text-white gradient-neon"
                >
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em]">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
};

export default MobileTabBar;
