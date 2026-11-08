import { describe, expect, it } from 'vitest';
import { buildWhatsAppAppUrl, buildWhatsAppWebUrl, parseWhatsAppUrl } from './whatsappChooser';

describe('parseWhatsAppUrl', () => {
  it('lee número y texto de wa.me', () => {
    expect(parseWhatsAppUrl(`https://wa.me/584241772003?text=${encodeURIComponent('Hola + chao & más')}`))
      .toEqual({ phone: '584241772003', text: 'Hola + chao & más' });
  });

  it('lee whatsapp://send y api.whatsapp.com', () => {
    expect(parseWhatsAppUrl('whatsapp://send?phone=584121234567&text=Hola%20%F0%9F%91%8B'))
      .toEqual({ phone: '584121234567', text: 'Hola 👋' });
    expect(parseWhatsAppUrl('https://api.whatsapp.com/send?phone=58412&text=x'))
      .toEqual({ phone: '58412', text: 'x' });
  });

  it('acepta enlaces sin número', () => {
    expect(parseWhatsAppUrl('https://wa.me/?text=Hola')).toEqual({ phone: '', text: 'Hola' });
  });

  it('ignora enlaces que no son de WhatsApp', () => {
    expect(parseWhatsAppUrl('https://example.com/?text=x')).toBeNull();
    expect(parseWhatsAppUrl('/dashboard')).toBeNull();
  });
});

describe('buildWhatsApp*Url', () => {
  it('arma el enlace de la app y el de WhatsApp Web', () => {
    const target = { phone: '584241772003', text: 'Hola & chao' };
    expect(buildWhatsAppAppUrl(target)).toBe('whatsapp://send?phone=584241772003&text=Hola%20%26%20chao');
    expect(buildWhatsAppWebUrl(target)).toBe('https://web.whatsapp.com/send?phone=584241772003&text=Hola%20%26%20chao');
    expect(buildWhatsAppAppUrl({ phone: '', text: 'x' })).toBe('whatsapp://send?text=x');
  });
});
