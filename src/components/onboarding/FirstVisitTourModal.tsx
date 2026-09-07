import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';
import './siteTour.css';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { trackEvent } from '@/lib/analytics';

const SEEN_KEY = 'vortex_welcome_tour_seen';
// Mismo cartel de "¿Nuevo por aquí?" que ya mostraba UserMenu.tsx junto al
// ícono de usuario — si ya vio este modal (lo haya aceptado o no) no tiene
// sentido que le aparezca también ese globito después.
const LOGIN_HINT_DISMISSED_KEY = 'vortex_login_hint_dismissed';

// Deja terminar el SplashScreen (1.5s + 0.4s de fade, ver SplashScreen.tsx)
// antes de aparecer, para no competir con esa animación.
const SHOW_DELAY_MS = 2000;

const TOUR_STEPS: DriveStep[] = [
  {
    element: '#tour-hero',
    popover: {
      title: '¡Bienvenido a Vortex Streaming! 👋',
      description:
        'Vendemos cuentas y pantallas de streaming al mejor precio, con precios en USD y en Bs. del día. Te mostramos rápido cómo comprar.',
    },
  },
  {
    element: '#catalogo',
    popover: {
      title: 'Elegí tu servicio',
      description:
        'Este es nuestro catálogo: Netflix, Disney+, Max, combos y más. Elegí el que quieras y agregalo al carrito.',
    },
  },
  {
    element: '[data-tour="duration-select"]',
    popover: {
      title: 'Elegí la duración',
      description:
        'Muchos servicios tienen varias duraciones (15 días, 1 Mes, 3 Meses...), cada una con su propio precio. Tocá este selector en la tarjeta del servicio para cambiarla antes de agregar al carrito.',
    },
  },
  {
    element: '#tour-cart-link',
    popover: {
      title: 'Tu carrito',
      description: 'Acá vas a ver lo que agregaste. Cuando estés listo, tocá el carrito para continuar con la compra.',
    },
  },
  {
    element: '#how-it-works',
    popover: {
      title: 'Así se paga',
      description:
        'Pago Móvil, Binance, Zelle o transferencia. Pagás por fuera y subís la captura desde el checkout — nunca cargás datos bancarios en la web. En 20–30 min verificamos el pago y tenés tus datos listos.',
    },
  },
  {
    element: '#tour-whatsapp',
    popover: {
      title: '¿Tenés dudas?',
      description: 'Escribinos por WhatsApp en cualquier momento, te respondemos rápido.',
    },
  },
  {
    element: '#tour-login-link',
    popover: {
      title: 'Por último...',
      description:
        'Iniciá sesión o registrate acá para poder comprar y ver tus credenciales, perfiles y renovaciones en tu panel. ¡Ya podés empezar! 🚀',
    },
  },
];

const setFlag = (key: string) => {
  try {
    localStorage.setItem(key, '1');
  } catch {
    // localStorage no disponible (ej. modo privado estricto): no persiste, pero no rompe nada.
  }
};

const hasSeenTour = () => {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
};

const markSeen = () => {
  setFlag(SEEN_KEY);
  setFlag(LOGIN_HINT_DISMISSED_KEY);
};

/**
 * Modal de bienvenida para visitantes anónimos en la home. "Sí, soy nuevo"
 * dispara un recorrido con driver.js que va resaltando partes reales de la
 * página (hero, catálogo, duración, carrito, cómo se paga, WhatsApp, iniciar
 * sesión) explicando cada una. Solo se muestra en "/" porque ahí es donde
 * existen todos los elementos que señala — si el visitante entra por otra
 * página (ej. una landing de campaña) no lo ve hasta que pase por la home.
 *
 * No usa el <Dialog> compartido (@/components/ui/dialog): esa animación de
 * entrada combina zoom + slide sobre el contenido, y un modal con tanto
 * texto puede verse deformado mientras corre esa transición en algunos
 * dispositivos. Este diálogo propio solo anima opacidad.
 */
export function FirstVisitTourModal() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (loading || user) return;
    if (location.pathname !== '/') return;
    if (hasSeenTour()) return;

    const timer = setTimeout(() => {
      // Este modal ya cubre "¿nuevo por acá?" — evita que el globito de
      // inicio de sesión de UserMenu.tsx aparezca encima al mismo tiempo.
      window.dispatchEvent(new Event('vortex:welcome-tour-shown'));
      setOpen(true);
    }, SHOW_DELAY_MS);
    return () => clearTimeout(timer);
    // Solo nos importa la primera vez que se cumplen las condiciones en esta
    // página; no queremos reprogramar el timer en cada cambio de referencia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user, location.pathname]);

  const handleDismiss = () => {
    markSeen();
    setOpen(false);
  };

  const handleNotNew = () => {
    markSeen();
    setOpen(false);
    navigate('/auth');
  };

  const handleIsNew = () => {
    markSeen();
    setOpen(false);

    const driverObj = driver({
      showProgress: true,
      progressText: '{{current}} de {{total}}',
      nextBtnText: 'Siguiente',
      prevBtnText: 'Atrás',
      doneBtnText: 'Listo',
      stagePadding: 6,
      // Si un paso todavía no está en el DOM (ej. el catálogo carga en
      // diferido), espera hasta 3s a que aparezca; si nunca aparece, lo
      // salta en vez de trabarse mostrando un popover sin nada resaltado.
      waitForElement: 3000,
      steps: TOUR_STEPS.map((step) => ({ ...step, skipMissingElement: true })),
      onDestroyed: (_element, _step, opts) => {
        // El índice de estado se captura ANTES del reset interno de driver.js,
        // así que sigue apuntando al último paso activo aunque ya se haya
        // destruido el tour. Si coincide con el último paso, llegó al final
        // (clickeó "Listo") en vez de cerrar antes de tiempo.
        const reachedEnd = opts?.index === TOUR_STEPS.length - 1;
        if (!reachedEnd) return;

        toast.success('¡Ya sabés cómo comprar! Iniciá sesión o registrate cuando quieras 🙌');
        trackEvent('tutorial_completed', location.pathname, user?.id ?? null);
      },
    });

    driverObj.drive();
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => { if (!next) handleDismiss(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/10 bg-[#0d0d1a] p-6 shadow-2xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 duration-200"
        >
          <DialogPrimitive.Title className="text-xl font-semibold text-white">
            ¿Eres nuevo por acá? 👋
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="pt-2 text-sm leading-relaxed text-white/70">
            Te enseñamos lo que necesitas saber sobre la web y cómo realizar tus compras de forma exitosa.
          </DialogPrimitive.Description>

          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleIsNew}
              className="w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
            >
              Sí, soy nuevo
            </button>
            <button
              type="button"
              onClick={handleNotNew}
              className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/10"
            >
              No, no soy nuevo, ya tengo mi usuario
            </button>
          </div>

          <DialogPrimitive.Close
            aria-label="Cerrar"
            className="absolute right-4 top-4 text-white/40 transition hover:text-white"
          >
            <X className="h-4 w-4" />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
