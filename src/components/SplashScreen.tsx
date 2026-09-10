import { useEffect, useState } from 'react';
import logo from '@/assets/vortex-logo.png';

const SPLASH_VISIBLE_MS = 1500;
const FADE_OUT_MS = 400;

/**
 * Antes usaba framer-motion (AnimatePresence + motion.div/motion.img) para
 * un fade simple — este componente se monta siempre, en el camino crítico
 * de CADA carga de página (importado directo en App.tsx, no lazy), así que
 * arrastraba framer-motion completo al bundle inicial solo para esta
 * animación. Reemplazado por las utilidades CSS de tailwindcss-animate
 * (mismas que ya usa `dialog.tsx`), sin librería extra.
 */
const SplashScreen = () => {
  const [mounted, setMounted] = useState(true);
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const fadeTimer = setTimeout(() => setFadingOut(true), SPLASH_VISIBLE_MS);
    const unmountTimer = setTimeout(() => setMounted(false), SPLASH_VISIBLE_MS + FADE_OUT_MS);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(unmountTimer);
    };
  }, []);

  if (!mounted) return null;

  return (
    <div
      className={`fixed inset-0 z-[9999] flex items-center justify-center duration-[400ms] ease-out ${
        fadingOut ? 'animate-out fade-out-0' : ''
      }`}
      style={{ backgroundColor: '#030712' }}
      aria-hidden="true"
    >
      <img
        src={logo}
        alt="Vortex Streaming"
        width={192}
        height={192}
        className="w-40 h-40 sm:w-48 sm:h-48 select-none pointer-events-none animate-in fade-in-0 zoom-in-95 duration-[600ms] ease-out"
      />
    </div>
  );
};

export default SplashScreen;
