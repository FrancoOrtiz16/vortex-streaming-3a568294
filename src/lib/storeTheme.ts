export interface ProductSkin {
  background: string;
  accent: string;
  border: string;
}

const DEFAULT_SKIN: ProductSkin = {
  background: 'linear-gradient(135deg, #07070f 0%, #0d0d1a 50%, #07070f 100%)',
  accent: '#1a6fff',
  border: 'rgba(26,111,255,0.3)',
};

const SKINS: Record<string, ProductSkin> = {
  netflix: {
    background: 'linear-gradient(135deg, #1a0000 0%, #2d0000 50%, #1a0000 100%)',
    accent: '#e50914',
    border: 'rgba(229,9,20,0.3)',
  },
  disney: {
    background: 'linear-gradient(135deg, #000b2e 0%, #001a6e 50%, #000b2e 100%)',
    accent: '#0063e5',
    border: 'rgba(0,99,229,0.3)',
  },
  max: {
    background: 'linear-gradient(135deg, #0a0018 0%, #1a0045 50%, #0a0018 100%)',
    accent: '#5822b4',
    border: 'rgba(88,34,180,0.3)',
  },
  paramount: {
    background: 'linear-gradient(135deg, #000d1a 0%, #00224d 50%, #000d1a 100%)',
    accent: '#0066cc',
    border: 'rgba(0,102,204,0.3)',
  },
  spotify: {
    background: 'linear-gradient(135deg, #001a09 0%, #003314 50%, #001a09 100%)',
    accent: '#1db954',
    border: 'rgba(29,185,84,0.3)',
  },
  prime: {
    background: 'linear-gradient(135deg, #001020 0%, #002040 50%, #001020 100%)',
    accent: '#00a8e0',
    border: 'rgba(0,168,224,0.3)',
  },
  crunchyroll: {
    background: 'linear-gradient(135deg, #1a0800 0%, #3d1500 50%, #1a0800 100%)',
    accent: '#f47521',
    border: 'rgba(244,117,33,0.3)',
  },
  default: DEFAULT_SKIN,
};

const SKIN_MATCHERS: Array<{ key: string; test: RegExp }> = [
  { key: 'netflix', test: /netflix/ },
  { key: 'disney', test: /disney/ },
  { key: 'paramount', test: /paramount/ },
  { key: 'spotify', test: /spotify/ },
  { key: 'prime', test: /prime|amazon/ },
  { key: 'crunchyroll', test: /crunchyroll/ },
  { key: 'max', test: /\bmax\b|hbo/ },
];

/**
 * Resuelve la clave de piel de un servicio UNA sola vez, en la capa de datos.
 * Si el nombre menciona más de un servicio (combos tipo "Prime Video + Max")
 * se usa la piel neutra en vez de la del último match.
 */
export function resolveSkinKey(serviceName: string): string {
  const normalized = (serviceName ?? '').toLowerCase();
  if (!normalized) return 'default';
  const matches = SKIN_MATCHERS.filter((m) => m.test.test(normalized));
  if (matches.length !== 1) return 'default';
  return matches[0].key;
}

export function getServiceSkin(serviceName: string, explicitSkin?: string | null): ProductSkin {
  if (explicitSkin && SKINS[explicitSkin.toLowerCase()]) {
    return SKINS[explicitSkin.toLowerCase()];
  }
  return SKINS[resolveSkinKey(serviceName)] ?? DEFAULT_SKIN;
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
