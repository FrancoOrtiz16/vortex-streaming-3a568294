import type { User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { formatDurationLabel } from '@/lib/durationVariants';
import type { CartDiscountLine, CartItem } from '@/store/cartStore';

interface BuildConfirmationMessageParams {
  user: User;
  isVES: boolean;
  total: number;
  totalConvertedAmount: number;
  /** Para convertir los montos de descuento/comisión (siempre en USD, ver
   * cartStore.ts y paymentFees.ts) a la misma moneda que "Monto" cuando se
   * paga en VES — sin esto el mensaje mezclaba "Monto: Bs 3650" con
   * "-$10.00" en la misma línea, imposible de reconciliar a simple vista. */
  safeExchangeRate: number;
  purchaseExchangeRate?: number;
  rateSavingsVes?: number;
  renewalItems: CartItem[];
  newStreamingItems: CartItem[];
  gamingItems: CartItem[];
  /** Motivos del descuento (promoción de complemento, código, crédito o
   * cantidad), para que el mensaje explique de dónde sale la rebaja. */
  discountBreakdown?: CartDiscountLine[];
  /** Comisión de PayPal ya incluida en `total` — se explica aparte para que
   * el admin no piense que el pedido está cobrado de más contra catálogo. */
  paypalFeeAmount?: number;
}

/** Arma el mensaje de WhatsApp que confirma el pedido recién creado — un
 * detalle por servicio si son solo renovaciones, o un resumen de la compra
 * (streaming + recargas gaming) en cualquier otro caso. */
export async function buildCheckoutConfirmationMessage({
  user,
  isVES,
  total,
  totalConvertedAmount,
  safeExchangeRate,
  purchaseExchangeRate = safeExchangeRate,
  rateSavingsVes = 0,
  renewalItems,
  newStreamingItems,
  gamingItems,
  discountBreakdown = [],
  paypalFeeAmount = 0,
}: BuildConfirmationMessageParams): Promise<string> {
  let displayName = user.user_metadata?.display_name || 'Cliente';
  try {
    const { data: profileData } = await supabase
      .from('profiles')
      .select('display_name')
      .eq('user_id', user.id)
      .maybeSingle();
    if (profileData?.display_name) {
      displayName = profileData.display_name;
    } else if (!user.user_metadata?.display_name) {
      displayName = user.email?.split('@')[0] || 'Cliente';
    }
  } catch {
    // non-fatal: keep fallback name
  }

  const hasOnlyRenewals = newStreamingItems.length === 0 && gamingItems.length === 0 && renewalItems.length > 0;

  if (hasOnlyRenewals) {
    const renewalDetailsArr = await Promise.all(
      renewalItems.map(async (item, idx) => {
        const serviceName = item.product.name;
        const durationDays = item.product.duration_days ?? 30;
        const durationLabel = formatDurationLabel(durationDays);

        let credentialEmail = 'Pendiente';
        if (item.product.subscription_id) {
          try {
            const { data: credData } = await supabase.rpc('get_subscription_credentials', {
              _subscription_id: item.product.subscription_id,
            });
            const row = Array.isArray(credData) ? credData[0] : credData;
            if (row?.credential_email) {
              credentialEmail = row.credential_email;
            }
          } catch {
            // non-fatal: keep 'Pendiente'
          }
        }

        return `🎬 Servicio (${idx + 1}/${renewalItems.length}): ${serviceName}\n📧 Correo: ${credentialEmail}\n🗓️ Tiempo: ${durationLabel}\n📌 Comprobante: Pendiente`;
      })
    );

    const renewalDetails = renewalDetailsArr.join('\n\n');

    return `♻️ ¡RENOVACIÓN PENDIENTE! ♻️

Hola Vortex, mi renovación se ha procesado.

📌 DETALLE DEL SERVICIO:
${renewalDetails}`;
  }

  // Format new purchase message without a receipt link
  const serviceList = newStreamingItems
    .map(item => `${item.product.name} x${item.quantity}`)
    .join(', ');

  const gamingList = gamingItems
    .map(item => {
      const identifiers = [
        item.product.player_id ? `ID: ${item.product.player_id}` : null,
        item.product.server_id ? `Servidor: ${item.product.server_id}` : null,
        item.product.email ? `Correo: ${item.product.email}` : null,
      ].filter(Boolean).join(' · ');
      return `${item.product.name} → ${identifiers} x${item.quantity}`;
    })
    .join('\n');

  const monto = isVES
    ? `Bs ${totalConvertedAmount.toFixed(2)}`
    : `$${total.toFixed(2)}`;

  const comprobante = '\n📌 Comprobante: Cargado ✅';

  // Los montos de descuento/comisión siempre se calculan en USD (cartStore.ts,
  // paymentFees.ts); se convierten acá a la misma moneda que "Monto" para que
  // el mensaje no mezcle "Bs" y "$" en la misma confirmación.
  const formatSameCurrency = (usdAmount: number) => isVES && renewalItems.length === 0
    ? `Bs ${(usdAmount * purchaseExchangeRate).toFixed(2)}` : `$${usdAmount.toFixed(2)}`;
  const ratePromotionBlock = rateSavingsVes > 0
    ? `\n🏷️ *Ahorro por la tasa en compras nuevas:* Bs ${rateSavingsVes.toFixed(2)}` : '';

  const discountBlock = discountBreakdown.length > 0
    ? `\n🏷️ *Descuentos aplicados:*\n${discountBreakdown
        .map(line => `• ${line.label}: -${formatSameCurrency(line.amount)}`)
        .join('\n')}`
    : '';

  const gamingBlock = gamingItems.length > 0 ? `\n🎮 *Recargas gaming:*\n${gamingList}` : '';

  const paypalFeeBlock = paypalFeeAmount > 0
    ? `\n💳 *Incluye comisión PayPal:* +${formatSameCurrency(paypalFeeAmount)}`
    : '';

  return `🛒 *NUEVA COMPRA RECIBIDA*

👤 *Cliente:* ${displayName}
📺 *Servicio:* ${serviceList || 'Ver detalle abajo'}${gamingBlock}
💰 *Monto:* ${monto}${discountBlock}${ratePromotionBlock}${paypalFeeBlock}
${comprobante}`;
}
