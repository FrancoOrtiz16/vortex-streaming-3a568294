import { useEffect, useState } from 'react';

const MIN_VISIBLE_MS = 250;
const FADE_OUT_MS = 300;

/**
 * Pantalla de carga de la marca. La misma se pinta primero en index.html
 * (dentro de #root, antes de que cargue el JavaScript) para que al entrar no
 * se vea una pantalla negra; este componente la continúa con el mismo
 * aspecto y se retira apenas la app montó, con un fundido corto. Antes tenía
 * una espera fija de 1,5 s en cada carga aunque la web ya estuviera lista.
 * Estilos en index.html (.vx-splash), compartidos por las dos versiones.
 */
const SplashScreen = () => {
  const [mounted, setMounted] = useState(true);
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const fadeTimer = setTimeout(() => setFadingOut(true), MIN_VISIBLE_MS);
    const unmountTimer = setTimeout(() => setMounted(false), MIN_VISIBLE_MS + FADE_OUT_MS);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(unmountTimer);
    };
  }, []);

  if (!mounted) return null;

  return (
    <div className={`vx-splash${fadingOut ? ' vx-splash--out' : ''}`} aria-hidden="true">
      <div className="vx-splash__box">
        <img src="/apple-touch-icon.png" alt="" width={84} height={84} className="vx-splash__logo" />
        <p className="vx-splash__name">VORTEX <span>STREAMING</span></p>
        <div className="vx-splash__bar"><i /></div>
      </div>
    </div>
  );
};

export default SplashScreen;
