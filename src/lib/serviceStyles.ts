export interface ServiceStyles {
  background: string;
  accent: string;
  border: string;
}

const hexToRgb = (hex: string) => {
  const clean = hex.replace('#', '').trim();
  const normalized = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  const value = parseInt(normalized, 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
};

const rgba = (hex: string, alpha: number) => {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const darken = (hex: string, factor: number) => {
  const { r, g, b } = hexToRgb(hex);
  const d = (channel: number) => Math.round(channel * factor);
  return `rgb(${d(r)}, ${d(g)}, ${d(b)})`;
};

const isValidHex = (value: string | null | undefined): value is string =>
  !!value && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim());

const hexToHsl = (hex: string) => {
  const { r, g, b } = hexToRgb(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  const d = max - min;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    switch (max) {
      case rn: h = ((gn - bn) / d) % 6; break;
      case gn: h = (bn - rn) / d + 2; break;
      default: h = (rn - gn) / d + 4; break;
    }
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s, l };
};

const hslToHex = (h: number, s: number, l: number) => {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) { r = c; g = x; b = 0; }
  else if (h < 120) { r = x; g = c; b = 0; }
  else if (h < 180) { r = 0; g = c; b = x; }
  else if (h < 240) { r = 0; g = x; b = c; }
  else if (h < 300) { r = x; g = 0; b = c; }
  else { r = c; g = 0; b = x; }
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

// El texto del precio usa este color de acento. Si el color elegido en el
// inventario es oscuro, se aclara para que siga siendo legible sobre el
// fondo de la tarjeta (que se genera a partir del mismo color, oscurecido).
// Se devuelve en hex porque el resto del código arma variantes con alfa
// concatenando dígitos hex (ej. `${accent}66`) para glows y overlays.
const ensureReadableAccent = (hex: string) => {
  const { h, s, l } = hexToHsl(hex);
  const targetL = Math.max(l, 0.6);
  const targetS = Math.max(s, 0.55);
  return hslToHex(h, targetS, targetL);
};

/** Fondo de las tarjetas del catálogo (ProductCard y GamingTopupGrid): el
 * degradado del servicio con un brillo de su color de acento que baja desde
 * arriba. `accent` siempre es hex de 6 dígitos (ver ensureReadableAccent),
 * por eso se le puede concatenar el alfa. */
/** Filtro de los logos: un contorno claro muy fino y un halo blanco
 * suave para que los logos oscuros resalten sobre el fondo del mismo
 * color, más el resplandor del color del servicio debajo. */
export const logoContrastFilter = (accent: string) =>
  `drop-shadow(0 0 1px rgba(255,255,255,0.5)) drop-shadow(0 0 10px rgba(255,255,255,0.22)) drop-shadow(0 12px 24px ${accent}73)`;

export const catalogCardBackground = (styles: ServiceStyles) =>
  `radial-gradient(130% 60% at 50% 0%, ${styles.accent}59, transparent 70%), ${styles.background}`;

// Glow "fosforescente" para el precio: un halo sutil del color de acento
// justo detrás de la letra, sin difuminar los dígitos, para que resalte
// incluso sobre tarjetas muy oscuras sin verse borroso.
export const priceGlowStyle = (color: string) => ({
  color,
  textShadow: `0 0 4px ${color}aa, 0 0 10px ${color}80`,
});

// Los colores elegidos en el inventario se usan (aclarados si hace falta) como
// acento, pero el fondo de la tarjeta se oscurece para mantener el mismo look
// "oscuro con tinte de color" que ya tienen las tarjetas mapeadas por nombre
// más abajo.
const buildCustomStyles = (color: string, secondaryColor?: string | null): ServiceStyles => {
  const base = darken(color, 0.16);
  const mid = darken(color, 0.28);
  const accent = ensureReadableAccent(color);

  if (isValidHex(secondaryColor)) {
    const secondaryBase = darken(secondaryColor, 0.16);
    return {
      background: `linear-gradient(135deg, ${base} 0%, ${mid} 45%, ${secondaryBase} 100%)`,
      accent,
      border: rgba(secondaryColor, 0.35),
    };
  }

  return {
    background: `linear-gradient(135deg, ${base} 0%, ${mid} 50%, ${base} 100%)`,
    accent,
    border: rgba(color, 0.3),
  };
};

export const getServiceStyles = (
  serviceName: string,
  color?: string | null,
  secondaryColor?: string | null,
): ServiceStyles => {
  if (isValidHex(color)) {
    return buildCustomStyles(color, secondaryColor);
  }

  const key = String(serviceName || '').toLowerCase();

  if (key.includes('netflix')) {
    return {
      background: 'linear-gradient(135deg, #1a0000 0%, #2d0000 50%, #1a0000 100%)',
      accent: '#e50914',
      border: 'rgba(229,9,20,0.3)',
    };
  }
  if (key.includes('disney')) {
    return {
      background: 'linear-gradient(135deg, #000b2e 0%, #001a6e 50%, #000b2e 100%)',
      accent: '#0063e5',
      border: 'rgba(0,99,229,0.3)',
    };
  }
  if (key.includes('max')) {
    return {
      background: 'linear-gradient(135deg, #0a0018 0%, #1a0045 50%, #0a0018 100%)',
      accent: '#5822b4',
      border: 'rgba(88,34,180,0.3)',
    };
  }
  if (key.includes('paramount')) {
    return {
      background: 'linear-gradient(135deg, #000d1a 0%, #00224d 50%, #000d1a 100%)',
      accent: '#0066cc',
      border: 'rgba(0,102,204,0.3)',
    };
  }
  if (key.includes('spotify')) {
    return {
      background: 'linear-gradient(135deg, #001a09 0%, #003314 50%, #001a09 100%)',
      accent: '#1db954',
      border: 'rgba(29,185,84,0.3)',
    };
  }
  if (key.includes('amazon') || key.includes('prime')) {
    return {
      background: 'linear-gradient(135deg, #001020 0%, #002040 50%, #001020 100%)',
      accent: '#00a8e0',
      border: 'rgba(0,168,224,0.3)',
    };
  }
  if (key.includes('crunchyroll')) {
    return {
      background: 'linear-gradient(135deg, #1a0800 0%, #3d1500 50%, #1a0800 100%)',
      accent: '#f47521',
      border: 'rgba(244,117,33,0.3)',
    };
  }
  if (key.includes('free fire')) {
    return {
      background: 'linear-gradient(135deg, #1a0a00 0%, #3d1f00 50%, #1a0a00 100%)',
      accent: '#ff6600',
      border: 'rgba(255,102,0,0.3)',
    };
  }
  if (key.includes('mobile legends')) {
    return {
      background: 'linear-gradient(135deg, #1a0000 0%, #400000 50%, #1a0000 100%)',
      accent: '#cc0000',
      border: 'rgba(204,0,0,0.3)',
    };
  }
  if (key.includes('roblox')) {
    return {
      background: 'linear-gradient(135deg, #0d0d0d 0%, #1a1a1a 50%, #0d0d0d 100%)',
      accent: '#ff0000',
      border: 'rgba(255,0,0,0.3)',
    };
  }
  if (key.includes('pubg')) {
    return {
      background: 'linear-gradient(135deg, #0d0d00 0%, #1a1a00 50%, #0d0d00 100%)',
      accent: '#f5c518',
      border: 'rgba(245,197,24,0.3)',
    };
  }
  if (key.includes('fortnite')) {
    return {
      background: 'linear-gradient(135deg, #000d1a 0%, #001433 50%, #000d1a 100%)',
      accent: '#00d4ff',
      border: 'rgba(0,212,255,0.3)',
    };
  }

  return {
    background: 'linear-gradient(135deg, #07070f 0%, #0d0d1a 50%, #07070f 100%)',
    accent: '#1a6fff',
    border: 'rgba(26,111,255,0.3)',
  };
};

/**
 * Estilo de una tarjeta de gaming / gift card: se agrupan por juego, así que
 * se toma el color del primer paquete que tenga uno (el inventario lo
 * replica en todas las denominaciones del juego). Sin color, cae al estilo
 * automático por nombre — mismo comportamiento que streaming.
 */
export const getGamingGroupStyles = (
  gameName: string,
  items: Array<{ color?: string | null; secondary_color?: string | null }>,
): ServiceStyles => {
  const colored = items.find((item) => isValidHex(item.color));
  return getServiceStyles(gameName, colored?.color, colored?.secondary_color);
};
