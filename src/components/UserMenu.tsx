import { useEffect, useState } from 'react';
import { User, ShoppingCart, LayoutDashboard, LogOut, Shield, Store, BadgePercent, Gamepad2, Trophy, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const LOGIN_HINT_DISMISSED_KEY = 'vortex_login_hint_dismissed';

/**
 * Opciones del menú de cuenta. Se usa en la cabecera (computadora) y en el
 * botón "Cuenta" de la barra inferior (celular y tablet), así las dos
 * muestran siempre lo mismo.
 */
export const AccountMenuContent = ({ side = 'bottom', align = 'end', supportPanel = false }: {
  side?: 'top' | 'bottom';
  align?: 'start' | 'center' | 'end';
  supportPanel?: boolean;
}) => {
  const { isAdmin, isSupport, isBanned, isReseller, signOut } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  return (
      <DropdownMenuContent
        side={side}
        align={align}
        className="w-52 glass border-border backdrop-blur-xl rounded-xl p-1.5"
      >
        {!supportPanel && !isReseller && (
          <DropdownMenuItem asChild className="rounded-lg cursor-pointer text-foreground">
            <Link to="/dashboard" className="flex items-center gap-2">
              <LayoutDashboard className="w-4 h-4" />
              Mi Perfil / Historial
            </Link>
          </DropdownMenuItem>
        )}
        {!supportPanel && (
          <DropdownMenuItem asChild className="rounded-lg cursor-pointer text-foreground">
            <Link to="/cart" className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4" />
              Mi Carrito
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild className="rounded-lg cursor-pointer text-foreground">
          <Link to="/" className="flex items-center gap-2">
            <Store className="w-4 h-4" />
            Ver Tienda
          </Link>
        </DropdownMenuItem>
        {!supportPanel && isReseller && (
          <DropdownMenuItem asChild className="rounded-lg cursor-pointer text-foreground">
            <Link to="/reseller" className="flex items-center gap-2">
              <Store className="w-4 h-4" />
              Mi Panel
            </Link>
          </DropdownMenuItem>
        )}
        {!supportPanel && isReseller && (
          <DropdownMenuItem asChild className="rounded-lg cursor-pointer text-foreground">
            <Link to="/reseller/ranking" className="flex items-center gap-2">
              <Trophy className="w-4 h-4" />
              Ranking de Resellers
            </Link>
          </DropdownMenuItem>
        )}
        {!supportPanel && isReseller && (
          <DropdownMenuItem asChild className="rounded-lg cursor-pointer text-foreground">
            <Link to="/reseller/precios" className="flex items-center gap-2">
              <BadgePercent className="w-4 h-4" />
              Comparativa de Precios
            </Link>
          </DropdownMenuItem>
        )}
        {!supportPanel && isReseller && (
          <DropdownMenuItem asChild className="rounded-lg cursor-pointer text-foreground">
            <Link to="/reseller/precios-gaming" className="flex items-center gap-2">
              <Gamepad2 className="w-4 h-4" />
              Comparativa de Precios Gaming
            </Link>
          </DropdownMenuItem>
        )}
        {!supportPanel && (isAdmin || (isSupport && !isBanned)) && (
          <DropdownMenuItem asChild className="rounded-lg cursor-pointer text-foreground">
            <Link to={isAdmin ? "/admin-access" : "/admin-access/orders"} className="flex items-center gap-2">
              <Shield className="w-4 h-4" />
              {isAdmin ? "Panel Admin" : "Panel de Soporte"}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator className="bg-border" />
        <DropdownMenuItem
          onClick={handleSignOut}
          className="rounded-lg cursor-pointer text-destructive focus:text-destructive"
        >
          <LogOut className="w-4 h-4 mr-2" />
          Cerrar Sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
  );
};

const UserMenu = ({ supportPanel = false }: { supportPanel?: boolean }) => {
  const { user } = useAuth();
  const [showLoginHint, setShowLoginHint] = useState(false);

  useEffect(() => {
    if (user) return;
    try {
      if (localStorage.getItem(LOGIN_HINT_DISMISSED_KEY)) return;
    } catch {
      // localStorage no disponible (ej. modo privado estricto): mostrar igual, sin recordar el cierre.
    }
    setShowLoginHint(true);
  }, [user]);

  // El modal de bienvenida (FirstVisitTourModal.tsx) ya cubre "¿nuevo por
  // acá?" en la primera visita — si está por aparecer, oculta este globito
  // para no mostrar dos avisos iguales a la vez.
  useEffect(() => {
    const hide = () => setShowLoginHint(false);
    window.addEventListener('vortex:welcome-tour-shown', hide);
    return () => window.removeEventListener('vortex:welcome-tour-shown', hide);
  }, []);

  const dismissLoginHint = () => {
    setShowLoginHint(false);
    try {
      localStorage.setItem(LOGIN_HINT_DISMISSED_KEY, '1');
    } catch {
      // no-op
    }
  };

  if (!user) {
    return (
      <div className="relative">
        <Link
          id="tour-login-link"
          to="/auth"
          aria-label="Iniciar sesión"
          onClick={dismissLoginHint}
          className="p-2 rounded-lg hover:bg-secondary transition-colors block"
        >
          <User className="w-5 h-5 text-white" />
        </Link>
        {showLoginHint && (
          <div className="absolute right-0 top-full mt-2 z-50 w-72 rounded-xl border border-primary/30 bg-[#0d0d1a] shadow-xl p-4 animate-in fade-in slide-in-from-top-1">
            <div className="absolute -top-1.5 right-3 w-3 h-3 bg-[#0d0d1a] border-t border-l border-primary/30 rotate-45" />
            <button
              type="button"
              onClick={dismissLoginHint}
              aria-label="Cerrar aviso"
              className="absolute top-2 right-2 text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <p className="text-sm text-foreground pr-5 leading-relaxed">
              👋 ¿Nuevo por aquí? <span className="font-semibold">Inicia sesión o regístrate</span> aquí.
            </p>
          </div>
        )}
      </div>
    );
  }

  const displayName =
    user.user_metadata?.display_name ||
    user.email?.split('@')[0] ||
    'Usuario';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button id="tour-account-menu" className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-secondary transition-colors outline-none">
          <div className="w-7 h-7 rounded-full gradient-neon flex items-center justify-center text-primary-foreground text-xs font-bold">
            {displayName.charAt(0).toUpperCase()}
          </div>
          <span className="hidden sm:block text-sm font-medium max-w-[100px] truncate">
            {displayName}
          </span>
        </button>
      </DropdownMenuTrigger>
      <AccountMenuContent supportPanel={supportPanel} />
    </DropdownMenu>
  );
};

export default UserMenu;
