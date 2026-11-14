import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Compass, X } from 'lucide-react';
import { DIALOG_CLOSE_CLASS, DIALOG_CONTENT_CLASS, DIALOG_OVERLAY_CLASS } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { getCookieConsent } from '@/lib/cookieConsent';

const SEEN_KEY = 'vortex_welcome_tour_seen';
// Mismo cartel de "¿Nuevo por aquí?" que ya mostraba UserMenu.tsx junto al
// ícono de usuario — si ya vio este modal (lo haya aceptado o no) no tiene
// sentido que le aparezca también ese globito después.
const LOGIN_HINT_DISMISSED_KEY = 'vortex_login_hint_dismissed';

// Deja terminar el SplashScreen (1.5s + 0.4s de fade, ver SplashScreen.tsx)
// antes de aparecer, para no competir con esa animación.
const SHOW_DELAY_MS = 2000;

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
 * Usa DialogPrimitive directo (no el <DialogContent> compartido) pero con
 * las mismas clases de @/components/ui/dialog, para verse igual que el resto
 * de ventanas: hoja inferior en celular, ventana centrada en computadora.
 */
export function FirstVisitTourModal() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  // Al entrar por primera vez sale antes el aviso de cookies: la bienvenida
  // espera a que se responda, para no mostrar dos ventanas a la vez.
  const [consentDone, setConsentDone] = useState(() => getCookieConsent() !== null);

  useEffect(() => {
    if (consentDone) return;
    const onConsent = () => setConsentDone(true);
    window.addEventListener('vortex:cookie-consent', onConsent);
    return () => window.removeEventListener('vortex:cookie-consent', onConsent);
  }, [consentDone]);

  useEffect(() => {
    if (loading || user) return;
    if (location.pathname !== '/') return;
    if (hasSeenTour()) return;
    if (!consentDone) return;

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
  }, [loading, user, location.pathname, consentDone]);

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
    // driver.js (+ su CSS) pesa y solo hace falta para esta minoría de
    // visitantes que confirma que es nueva — se difiere del bundle inicial
    // en vez de cargarlo siempre para todo el mundo.
    const userId = user?.id ?? null;
    const pathname = location.pathname;
    void import('./siteTour').then(({ launchSiteTour }) => launchSiteTour(userId, pathname));
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => { if (!next) handleDismiss(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={DIALOG_OVERLAY_CLASS} />
        <DialogPrimitive.Content className={cn(DIALOG_CONTENT_CLASS, 'sm:max-w-md')}>
          <div className="flex items-start gap-3 pr-8">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              <DialogPrimitive.Title className="font-display text-[19px] font-bold leading-tight tracking-tight text-white">
                ¿Eres nuevo por acá? 👋
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-[13.5px] leading-relaxed text-[#98a1b3]">
                Te enseñamos lo que necesitas saber sobre la web y cómo realizar tus compras de forma exitosa.
              </DialogPrimitive.Description>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handleIsNew}
              className="h-11 w-full rounded-[12px] bg-[#2563eb] px-4 text-[14px] font-semibold text-white transition hover:bg-[#1d4ed8]"
            >
              Sí, soy nuevo
            </button>
            <button
              type="button"
              onClick={handleNotNew}
              className="min-h-[44px] w-full rounded-[12px] border border-[#283042] bg-white/[0.03] px-4 py-2.5 text-[14px] font-semibold text-white transition hover:bg-white/[0.07]"
            >
              No, ya tengo mi usuario
            </button>
          </div>

          <DialogPrimitive.Close
            aria-label="Cerrar"
            className={DIALOG_CLOSE_CLASS}
          >
            <X className="h-4 w-4" />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
