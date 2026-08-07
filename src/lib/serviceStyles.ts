export interface ServiceStyles {
  background: string;
  accent: string;
  border: string;
}

export const getServiceStyles = (serviceName: string): ServiceStyles => {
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
