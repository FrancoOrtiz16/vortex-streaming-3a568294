import { useEffect } from 'react';

/** App instalada: la animación dura ~3 s contados desde que se abrió. */
const APP_MIN_MS = 3000;
const APP_FADE_MS = 450;
/** Navegador: se retira apenas arranca la web. */
const WEB_MIN_MS = 250;
const WEB_FADE_MS = 300;

/**
 * Retira la pantalla de carga de la marca (#vx-splash, en index.html). La
 * pantalla vive fuera de #root para que React no la reemplace a mitad de la
 * animación: este componente solo decide cuándo hacer el fundido y quitarla.
 * En la app instalada espera a que se completen los ~3 s de la animación
 * (aunque la web haya cargado antes); en el navegador, unas décimas.
 */
const SplashScreen = () => {
  useEffect(() => {
    const el = document.getElementById('vx-splash');
    if (!el) return;
    const isApp = el.classList.contains('vx-splash--app');
    const wait = isApp ? Math.max(0, APP_MIN_MS - performance.now()) : WEB_MIN_MS;
    const fade = isApp ? APP_FADE_MS : WEB_FADE_MS;
    const fadeTimer = window.setTimeout(() => el.classList.add('vx-splash--out'), wait);
    const removeTimer = window.setTimeout(() => el.remove(), wait + fade);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(removeTimer);
    };
  }, []);

  return null;
};

export default SplashScreen;
