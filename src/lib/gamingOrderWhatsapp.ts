import { fetchProfileWhatsAppPhone } from '@/lib/profilePhone';
import { getWhatsAppUrl } from '@/lib/whatsapp';

/**
 * gamingOrderWhatsapp — arma y abre el mensaje de WhatsApp que confirma la
 * entrega de un pedido de recarga/gift card gaming. Sigue el mismo patrón
 * que el resto del admin (enlaces wa.me generados en el cliente, sin API):
 * ver createSubscriptionExpirationNotification en subscriptions-helpers.ts.
 */

export interface GamingOrderForWhatsApp {
  user_id: string;
  product_name: string;
  order_code: string | null;
  category?: string | null;
  gift_card_data?: string | null;
}

export function buildGamingOrderWhatsAppMessage(order: GamingOrderForWhatsApp): string {
  const codeLine = order.order_code ? ` (código ${order.order_code})` : '';
  const isGiftCard = order.category === 'gift_card';

  const intro = isGiftCard
    ? `🎁 ¡Hola! Tu gift card *${order.product_name}*${codeLine} ya fue entregada.`
    : `✅ ¡Hola! Tu recarga de *${order.product_name}*${codeLine} ya fue entregada.`;

  const giftCardBlock = isGiftCard && order.gift_card_data?.trim()
    ? `\n\n📋 Datos de tu gift card:\n${order.gift_card_data.trim()}`
    : '';

  return `${intro}${giftCardBlock}\n\nGracias por tu compra en Vortex Streaming. 🙌`;
}

export async function notifyGamingOrderByWhatsApp(order: GamingOrderForWhatsApp): Promise<{ ok: boolean; error?: string }> {
  const phone = await fetchProfileWhatsAppPhone(order.user_id);
  if (!phone) {
    return { ok: false, error: 'El cliente no tiene un número de WhatsApp registrado en su perfil.' };
  }

  const message = buildGamingOrderWhatsAppMessage(order);
  window.open(getWhatsAppUrl(message, phone), '_blank');
  return { ok: true };
}
