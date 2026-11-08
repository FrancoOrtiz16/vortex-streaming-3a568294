import { getAdminWhatsAppNumber, loadAdminWhatsAppNumber, useAdminWhatsAppNumber } from '@/lib/adminWhatsAppStore';

// Respaldo: solo se usa mientras no cargó el número configurado en Ajustes
// → "WhatsApp Admin" (app_settings.admin_whatsapp), o si está vacío.
export const WHATSAPP_NUMBER = '04241772003';

/** Número del negocio para soporte/comprobantes (el de Ajustes). */
export const getBusinessWhatsAppNumber = () => getAdminWhatsAppNumber(WHATSAPP_NUMBER);
export const loadBusinessWhatsAppNumber = () => loadAdminWhatsAppNumber(WHATSAPP_NUMBER);
export const useBusinessWhatsAppNumber = () => useAdminWhatsAppNumber(WHATSAPP_NUMBER);

const normalizeWhatsAppNumber = (number: string) => {
  const digits = number.replace(/[^0-9]/g, '');
  return digits.length === 11 && digits.startsWith('0') ? `58${digits.slice(1)}` : digits;
};

// wa.me (no whatsapp://): el esquema whatsapp:// solo lo resuelve un
// navegador con la app de WhatsApp registrada como manejador — en desktop
// (o un mobile sin la app instalada) la navegación falla en silencio, sin
// ningún error que capturar. wa.me funciona igual en ambos casos: en mobile
// abre la app si está instalada, en desktop abre WhatsApp Web. Esto importa
// especialmente en submitOrder.ts, donde es la única vía por la que el
// negocio se entera de una compra recién confirmada (window.location.href
// automático, sin que el cliente haga clic en nada).
//
// Al hacer clic, el enlace no se abre directo: WhatsAppChooserDialog
// pregunta si usar la app nativa o WhatsApp Web (src/lib/whatsappChooser.ts).
//
// Sin `number` se usa el número del negocio configurado en Ajustes. En
// componentes, pasar `useBusinessWhatsAppNumber()` para que el enlace se
// actualice apenas carga o cambia.
export const getWhatsAppUrl = (message: string, number: string = getBusinessWhatsAppNumber()) => {
  const sanitized = normalizeWhatsAppNumber(number);
  const encoded = encodeURIComponent(message);
  return sanitized
    ? `https://wa.me/${sanitized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
};

export const getWhatsAppSupportMessage = () => 'Hola, necesito soporte técnico de Vortex Streaming.';

export const getResellerUpgradeMessage = (email?: string) =>
  `Hola, acabo de crear mi cuenta${email ? ` (${email})` : ''} en Vortex Streaming y quiero que la activen como reseller.`;
