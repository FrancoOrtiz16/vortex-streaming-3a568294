// Consentimiento de cookies y almacenamiento del navegador.
//
// Necesarias (siempre activas, no se pueden apagar): sesión de la cuenta,
// carrito, moneda elegida y preferencias de la interfaz. Sin ellas la tienda
// no funciona.
// Estadísticas (opcionales): el registro propio de visitas (page_events, ver
// src/lib/analytics.ts), que usa un identificador anónimo de sesión. Solo se
// activan si la persona elige "Aceptar todas"; hasta entonces no se registra
// nada ni se crea el identificador.

export type CookieConsent = 'necessary' | 'all';

const STORAGE_KEY = 'vortex_cookie_consent_v1';
const EVENT = 'vortex:cookie-consent';

export function getCookieConsent(): CookieConsent | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { value?: string };
    return parsed.value === 'all' || parsed.value === 'necessary' ? parsed.value : null;
  } catch {
    return null;
  }
}

export function setCookieConsent(value: CookieConsent) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ value, at: new Date().toISOString() }));
    if (value === 'necessary') {
      // Sin estadísticas: se borra el identificador anónimo si ya existía.
      window.localStorage.removeItem('vortex_analytics_session_id');
    }
  } catch {
    // Sin almacenamiento disponible: se respeta la elección solo en esta visita.
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: value }));
}

export function hasAnalyticsConsent() {
  return getCookieConsent() === 'all';
}

/** Para reabrir el aviso desde el pie de página ("Cookies"). */
export function onCookieConsentRequest(handler: () => void) {
  const listener = () => handler();
  window.addEventListener('vortex:cookie-settings', listener);
  return () => window.removeEventListener('vortex:cookie-settings', listener);
}

export function openCookieSettings() {
  window.dispatchEvent(new Event('vortex:cookie-settings'));
}
