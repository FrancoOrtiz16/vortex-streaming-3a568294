/**
 * Guarded service-worker registration.
 * Registers /sw.js only on the published site. Inside the Lovable editor
 * preview / iframe / dev, it unregisters any existing worker so stale
 * shells never survive a code change.
 */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;

  const hostname = window.location.hostname;
  const search = window.location.search;

  const isPreviewHost =
    hostname.startsWith('id-preview--') ||
    hostname.startsWith('preview--') ||
    hostname === 'lovableproject.com' ||
    hostname.endsWith('.lovableproject.com') ||
    hostname === 'lovableproject-dev.com' ||
    hostname.endsWith('.lovableproject-dev.com') ||
    hostname === 'beta.lovable.dev' ||
    hostname.endsWith('.beta.lovable.dev');

  const inIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const killSwitch = /[?&]sw=off\b/.test(search);
  const isProd = import.meta.env.PROD;

  if (!isProd || inIframe || isPreviewHost || killSwitch) {
    // Refused: clean up any legacy registrations.
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => {
        const url = reg.active?.scriptURL || reg.installing?.scriptURL || reg.waiting?.scriptURL || '';
        if (url.endsWith('/sw.js')) reg.unregister().catch(() => {});
      });
    }).catch(() => {});
    return;
  }

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch((err) => {
      console.warn('[PWA] Service worker registration failed:', err);
    });
  });
}