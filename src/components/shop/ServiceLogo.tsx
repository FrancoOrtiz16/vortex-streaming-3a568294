import { CSSProperties, useEffect, useState } from 'react';

/**
 * Logo de un servicio que se aclara SOLO cuando se confunde con el fondo de
 * su tarjeta (p. ej. el Disney+ azul oscuro sobre la tarjeta azul). El resto
 * de los logos se muestran tal cual, con sus colores.
 *
 * Para decidirlo se mide el color promedio del logo (píxeles no
 * transparentes) en un canvas y se compara con el color del servicio. Si la
 * imagen no permite leerse (sin CORS) o es un ícono cuadrado con fondo
 * propio, no se toca.
 */

type Rgb = [number, number, number];

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: Rgb, b: Rgb) => {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
const hexToRgb = (hex: string): Rgb | null => {
  const m = /^#?([0-9a-f]{6})/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Color promedio del logo, o null si no se puede leer o tiene fondo propio. */
const logoColorCache = new Map<string, Promise<Rgb | null>>();
const readLogoColor = (src: string) => {
  let cached = logoColorCache.get(src);
  if (cached) return cached;
  cached = new Promise<Rgb | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 48;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
        }
        // Casi todo opaco: es un ícono con fondo propio, ya tiene contraste.
        if (n === 0 || n > size * size * 0.85) return resolve(null);
        resolve([r / n, g / n, b / n]);
      } catch {
        resolve(null); // canvas bloqueado por CORS
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
  logoColorCache.set(src, cached);
  return cached;
};

/** true cuando el logo casi no se distingue del fondo de su tarjeta. */
export const useLogoNeedsLift = (src: string | undefined, accent: string) => {
  const [lift, setLift] = useState(false);
  useEffect(() => {
    let alive = true;
    setLift(false);
    const accentRgb = hexToRgb(accent);
    if (!src || !accentRgb) return;
    readLogoColor(src).then((logo) => {
      if (!alive || !logo) return;
      // Fondo de la tarjeta junto al logo: el color del servicio sobre casi negro.
      const bg: Rgb = [accentRgb[0] * 0.35, accentRgb[1] * 0.35, accentRgb[2] * 0.35];
      setLift(contrast(logo, bg) < 2);
    });
    return () => { alive = false; };
  }, [src, accent]);
  return lift;
};

interface ServiceLogoProps {
  src: string;
  alt: string;
  accent: string;
  className?: string;
  style?: CSSProperties;
  scalePercent?: number | null;
  /** Resplandor del color del servicio debajo (tarjetas del catálogo). */
  glow?: boolean;
}

const ServiceLogo = ({ src, alt, accent, className, style, scalePercent, glow = false }: ServiceLogoProps) => {
  const lift = useLogoNeedsLift(src, accent);
  const filters = [
    // Logo poco visible: se muestra en blanco, como lo usan las propias marcas
    // sobre fondos de color.
    lift ? 'brightness(0) invert(1)' : '',
    glow ? `drop-shadow(0 12px 24px ${accent}73)` : '',
  ].filter(Boolean).join(' ');
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      style={{
        ...style,
        ...(scalePercent != null && { transform: `scale(${scalePercent / 100})` }),
        filter: filters || undefined,
      }}
      loading="lazy"
    />
  );
};

export default ServiceLogo;
