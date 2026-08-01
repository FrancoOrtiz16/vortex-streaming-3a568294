/**
 * Pieles por servicio para las tarjetas de la tienda.
 *
 * Cada plataforma tiñe su tarjeta con su propio color: fondo en gradiente de
 * tres paradas a 135°, un acento para precio e inicial, y un borde translúcido
 * del mismo tono. Los valores coinciden con tokens/services.css del sistema de
 * diseño.
 */

export interface ServiceSkin {
  background: string;
  accent: string;
  border: string;
}

const ramp = (from: string, to: string) =>
  `linear-gradient(135deg, ${from} 0%, ${to} 50%, ${from} 100%)`;

export const SERVICE_SKINS: Record<string, ServiceSkin> = {
  netflix:       { background: ramp('#1a0000', '#2d0000'), accent: '#e50914', border: 'rgba(229, 9, 20, 0.3)' },
  disney:        { background: ramp('#000b2e', '#001a6e'), accent: '#0063e5', border: 'rgba(0, 99, 229, 0.3)' },
  max:           { background: ramp('#0a0018', '#1a0045'), accent: '#5822b4', border: 'rgba(88, 34, 180, 0.3)' },
  paramount:     { background: ramp('#000d1a', '#00224d'), accent: '#0066cc', border: 'rgba(0, 102, 204, 0.3)' },
  spotify:       { background: ramp('#001a09', '#003314'), accent: '#1db954', border: 'rgba(29, 185, 84, 0.3)' },
  prime:         { background: ramp('#001020', '#002040'), accent: '#00a8e0', border: 'rgba(0, 168, 224, 0.3)' },
  crunchyroll:   { background: ramp('#1a0800', '#3d1500'), accent: '#f47521', border: 'rgba(244, 117, 33, 0.3)' },
  vix:           { background: ramp('#1a0014', '#3d0030'), accent: '#ff2d8f', border: 'rgba(255, 45, 143, 0.3)' },
  canva:         { background: ramp('#001a1a', '#003333'), accent: '#00c4cc', border: 'rgba(0, 196, 204, 0.3)' },
  freefire:      { background: ramp('#1a0d00', '#3d1f00'), accent: '#ff9500', border: 'rgba(255, 149, 0, 0.3)' },
  mobilelegends: { background: ramp('#0d0018', '#1f0038'), accent: '#8b5cf6', border: 'rgba(139, 92, 246, 0.3)' },
  roblox:        { background: ramp('#18000a', '#380018'), accent: '#e2231a', border: 'rgba(226, 35, 26, 0.3)' },
  pubg:          { background: ramp('#141400', '#2e2e00'), accent: '#f2a900', border: 'rgba(242, 169, 0, 0.3)' },
  fortnite:      { background: ramp('#0a0a20', '#151545'), accent: '#7b5cff', border: 'rgba(123, 92, 255, 0.3)' },
  default:       { background: ramp('#07070f', '#0d0d1a'), accent: '#1a6fff', border: 'rgba(26, 111, 255, 0.3)' },
};

const ALIASES: Array<[needle: string, key: string]> = [
  ['netflix', 'netflix'],
  ['disney', 'disney'],
  ['paramount', 'paramount'],
  ['crunchyroll', 'crunchyroll'],
  ['spotify', 'spotify'],
  ['prime video', 'prime'],
  ['prime', 'prime'],
  ['hbo', 'max'],
  ['max', 'max'],
  ['vix', 'vix'],
  ['canva', 'canva'],
  ['free fire', 'freefire'],
  ['freefire', 'freefire'],
  ['mobile legends', 'mobilelegends'],
  ['roblox', 'roblox'],
  ['pubg', 'pubg'],
  ['fortnite', 'fortnite'],
];

const SORTED_ALIASES = [...ALIASES].sort((a, b) => b[0].length - a[0].length);

export const getServiceSkin = (
  serviceName?: string | null,
  explicitSkin?: string | null
): ServiceSkin => {
  const explicit = explicitSkin?.trim().toLowerCase();
  if (explicit && SERVICE_SKINS[explicit]) return SERVICE_SKINS[explicit];

  const name = (serviceName ?? '').trim().toLowerCase();
  if (!name) return SERVICE_SKINS.default;

  if (name.includes('+') && /\s\+\s/.test(name)) return SERVICE_SKINS.default;
  if (name.includes('combo')) return SERVICE_SKINS.default;

  const hit = SORTED_ALIASES.find(([needle]) => name.includes(needle));
  return hit ? SERVICE_SKINS[hit[1]] : SERVICE_SKINS.default;
};

export const getServiceStyles = getServiceSkin;

export default getServiceSkin;

export function resolveSkinKey(serviceName: string): string {
  const normalized = (serviceName ?? '').trim().toLowerCase();
  if (!normalized) return 'default';

  const hit = SORTED_ALIASES.find(([needle]) => normalized.includes(needle));
  return hit ? hit[1] : 'default';
}

export function formatUsdAndBs(usd: number, rate: number) {
  return {
    usd: usd.toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
    bs: `${(usd * rate).toLocaleString('es-VE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} Bs.`,
  };
}
