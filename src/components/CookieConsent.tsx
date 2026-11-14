import { useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { Cookie } from 'lucide-react';
import { getCookieConsent, onCookieConsentRequest, setCookieConsent, type CookieConsent as Consent } from '@/lib/cookieConsent';

/**
 * Aviso de cookies: aparece hasta que la persona elige. "Solo necesarias" no
 * activa nada opcional; "Aceptar todas" activa las estadísticas propias de
 * visitas. Se puede volver a abrir desde "Cookies" en el pie de página.
 */
export function CookieConsent() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [stats, setStats] = useState(false);

  useEffect(() => {
    const current = getCookieConsent();
    setStats(current === 'all');
    if (current === null) setOpen(true);
    return onCookieConsentRequest(() => {
      setStats(getCookieConsent() === 'all');
      setDetails(true);
      setOpen(true);
    });
  }, []);

  // No se muestra encima de otra ventana abierta (p. ej. la bienvenida del
  // tutorial): espera a que se cierre para no tapar una con otra.
  const [otherDialog, setOtherDialog] = useState(false);
  useEffect(() => {
    if (!open) return;
    const check = () =>
      setOtherDialog(Boolean(document.querySelector('[role="dialog"][data-state="open"]:not([aria-label="Cookies"])')));
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] });
    return () => observer.disconnect();
  }, [open]);

  // El panel admin y el portal del proveedor no son páginas para clientes.
  if (!open || otherDialog || pathname.startsWith('/admin-access') || pathname.startsWith('/proveedor')) return null;

  const choose = (value: Consent) => {
    setCookieConsent(value);
    setOpen(false);
    setDetails(false);
  };

  return (
    <div
      role="dialog"
      aria-label="Cookies"
      className="fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] [.has-tabbar_&]:bottom-[calc(76px+env(safe-area-inset-bottom))] lg:[.has-tabbar_&]:bottom-5 z-[10000] mx-auto max-w-[520px] rounded-[18px] border border-[#283042] bg-[#0b0f17]/95 p-4 text-white shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur-md lg:bottom-5 lg:left-5 lg:right-auto lg:mx-0"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#1a8cff]/[0.12] text-[#5aaeff]">
          <Cookie className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="font-display text-[15px] font-semibold">Cookies</p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#98a1b3]">
            Usamos lo necesario para que la tienda funcione (tu sesión, el carrito y tus preferencias). Con tu permiso, también contamos visitas de forma anónima para mejorar la web.{' '}
            <Link to="/terminos" className="text-[#5aaeff] hover:underline">Más información</Link>
          </p>
        </div>
      </div>

      {details && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#283042] px-3 py-2">
            <div>
              <p className="text-[13px] font-semibold">Necesarias</p>
              <p className="text-[11.5px] text-[#647086]">Sesión, carrito, moneda y preferencias.</p>
            </div>
            <span className="text-[11px] font-semibold text-emerald-400">Siempre activas</span>
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#283042] px-3 py-2">
            <div>
              <p className="text-[13px] font-semibold">Estadísticas</p>
              <p className="text-[11.5px] text-[#647086]">Visitas anónimas, sin publicidad ni terceros.</p>
            </div>
            <input type="checkbox" className="h-4 w-4 accent-[#1a8cff]" checked={stats} onChange={(e) => setStats(e.target.checked)} />
          </label>
        </div>
      )}

      <div className="mt-3 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">
        {details ? (
          <>
            <button type="button" onClick={() => choose('necessary')} className="h-10 rounded-[11px] border border-[#283042] bg-white/[0.03] text-[13px] font-semibold hover:bg-white/[0.07]">
              Solo necesarias
            </button>
            <button type="button" onClick={() => choose(stats ? 'all' : 'necessary')} className="h-10 rounded-[11px] bg-[#2563eb] text-[13px] font-semibold hover:bg-[#1d4ed8]">
              Guardar
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => choose('necessary')} className="h-10 rounded-[11px] border border-[#283042] bg-white/[0.03] text-[13px] font-semibold hover:bg-white/[0.07]">
              Solo necesarias
            </button>
            <button type="button" onClick={() => choose('all')} className="h-10 rounded-[11px] bg-[#2563eb] text-[13px] font-semibold hover:bg-[#1d4ed8]">
              Aceptar todas
            </button>
          </>
        )}
      </div>
      {!details && (
        <button type="button" onClick={() => setDetails(true)} className="mt-2 w-full text-center text-[12px] font-semibold text-[#98a1b3] hover:text-white">
          Configurar
        </button>
      )}
    </div>
  );
}
