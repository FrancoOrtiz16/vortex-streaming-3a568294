import type { User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { createNewSubscriptionInstance, renewExistingSubscription } from '@/lib/subscriptionManager';
import { createGamingTopupOrder } from '@/lib/gamingTopupManager';
import { GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE } from '@/lib/gamingPricing';
import { formatDurationLabel } from '@/lib/durationVariants';
import { getWhatsAppUrl, loadBusinessWhatsAppNumber } from '@/lib/whatsapp';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { redeemPromoCode, consumeOwnerPendingDiscount } from '@/lib/promoCodes';
import type { CartDiscountLine, CartItem } from '@/store/cartStore';
import { isCartUserAdmin } from '@/store/cartStore';
import { isMaintenanceActive } from '@/lib/maintenanceStore';
import type { PaymentMethod as PMType } from '../PaymentMethods';
import type { AppliedPromo } from './usePromoCode';
import { buildCheckoutConfirmationMessage } from './checkoutWhatsappMessage';
import { getVesCheckoutTotals, type VesCheckoutQuote } from '@/lib/vesCheckoutRates';

/** Se lanza cuando falla algo a mitad de la creación del pedido. Carga, por
 * cart_key, cuántas UNIDADES ya se llegaron a comprar antes del error (no
 * solo si el ítem "ya se compró" como un todo) — un ítem con quantity 3
 * puede fallar en la 3ra unidad después de crear la 1ra y la 2da con
 * éxito, y quien capture esto necesita bajar la cantidad en el carrito a
 * solo la que faltó, no sacar el ítem entero (perdería las 2 que ya se
 * compraron) ni dejarlo entero (un reintento duplicaría esas 2). */
export class CheckoutSubmissionError extends Error {
  succeededUnitsByKey: Map<string, number>;
  constructor(message: string, succeededUnitsByKey: Map<string, number>) {
    super(message);
    this.name = 'CheckoutSubmissionError';
    this.succeededUnitsByKey = succeededUnitsByKey;
  }
}

export interface SubmitCheckoutOrderParams {
  user: User;
  isAdmin: boolean;
  isReseller: boolean;
  items: CartItem[];
  total: number;
  receiptUrl: string;
  selectedMethod: PMType;
  profilePhone: string | null;
  appliedPromo: AppliedPromo | null;
  /** Motivos del descuento, para explicarlos en el mensaje de WhatsApp. */
  discountBreakdown?: CartDiscountLine[];
  /** El % de crédito acumulado del dueño de un código, pero SOLO si fue
   * realmente el descuento aplicado a esta compra (0 si el cliente lo dejó
   * para después o lo tapó con un código a mano) — este valor decide tanto
   * si se consume (consumeOwnerPendingDiscount más abajo) como el
   * `promo_discount_percentage` que se audita en la orden, así que nunca
   * debe ser el saldo crudo sin chequear que se haya usado (ver el cálculo
   * en CheckoutDialog/index.tsx, handleConfirm). */
  ownerPendingDiscount: number;
  /** Solo productos streaming nuevos — misma franja que usó la vista previa
   * del código, para que el % canjeado acá coincida con el que se le mostró
   * al cliente al aplicarlo (ver usePromoCode.ts). */
  streamingCount: number;
  isVES: boolean;
  totalConvertedAmount: number;
  safeExchangeRate: number;
  vesQuote?: VesCheckoutQuote | null;
  /** Comisión de PayPal ya sumada dentro de `total` (ver paymentFees.ts).
   *  Se guarda aparte solo para auditoría (notes) y para explicarla en el
   *  mensaje de WhatsApp — no se usa para recalcular nada acá. */
  paypalFeeAmount?: number;
}

export interface SubmitCheckoutOrderResult {
  whatsappUrl: string;
}

const cartItemKey = (item: { product: { cart_key?: string; id: string } }) => item.product.cart_key ?? item.product.id;

/**
 * Crea la orden, procesa cada ítem del carrito (suscripciones nuevas,
 * recargas gaming, renovaciones), canjea el código promocional/crédito
 * acumulado si corresponde, registra el historial de pago y arma el mensaje
 * de WhatsApp de confirmación. Si algo falla a mitad de camino, borra la
 * orden huérfana y relanza un CheckoutSubmissionError con lo que sí se
 * llegó a comprar, para que el llamador pueda sacarlo del carrito.
 */
export async function submitCheckoutOrder(params: SubmitCheckoutOrderParams): Promise<SubmitCheckoutOrderResult> {
  const {
    user, isAdmin, isReseller, items, total, receiptUrl, selectedMethod, profilePhone,
    appliedPromo, discountBreakdown, ownerPendingDiscount, streamingCount, isVES, totalConvertedAmount, safeExchangeRate,
    paypalFeeAmount, vesQuote,
  } = params;

  let createdOrderIdForCleanup: string | null = null;
  const succeededUnitsByKey = new Map<string, number>();
  const addSucceededUnits = (key: string, units: number) => {
    succeededUnitsByKey.set(key, (succeededUnitsByKey.get(key) ?? 0) + units);
  };

  try {
    console.debug('[Checkout] Starting order creation');

    // Step 1: Create order
    const formatDurationForOrder = (days?: number) => formatDurationLabel(days ?? 30);
    // `total` ya refleja el precio de reseller correcto: cada item se agrega
    // al carrito con getResellerPrice ya aplicado (o se corrige antes de
    // pagar vía refreshPrices/getResellerPrice), y el descuento automático
    // por cantidad -si corresponde a resellers- ya está restado. Antes acá
    // se recalculaba aparte con getResellerPrice(item.product.id,
    // item.product.price), lo que podía descontar dos veces (el precio ya
    // venía ajustado) y siempre ignoraba el descuento por cantidad,
    // cobrándole de más al reseller sin que el total mostrado en pantalla
    // coincidiera con el enviado.
    const orderTotal = total;
    const orderNoteFragments: string[] = [];
    if (isReseller) orderNoteFragments.push(`reseller_price:${Number(orderTotal.toFixed(2))}`);
    if (paypalFeeAmount && paypalFeeAmount > 0) orderNoteFragments.push(`paypal_fee:${Number(paypalFeeAmount.toFixed(2))}`);
    const orderNotes = orderNoteFragments.length > 0 ? orderNoteFragments.join('|') : undefined;

    // Código promocional o crédito acumulado del dueño de un código: nunca
    // para resellers (ya compran a su propio precio configurado).
    const effectiveDiscountPercentage = isReseller
      ? null
      : appliedPromo
        ? appliedPromo.discountPercentage
        : (ownerPendingDiscount > 0 ? ownerPendingDiscount : null);

    const productNames = items
      .map(i => i.product.renewal
        // "· N días" solo si el cliente eligió otro tiempo: validate_order_total
        // lo lee para cobrar ese tiempo (variante del catálogo o proporcional
        // al plan, ver 20261004020000_renewal_plan_choice.sql).
        ? `${i.product.name} (Renovación: ${i.product.unique_service_id || i.product.subscription_id}${i.product.renewal_days ? ` · ${i.product.renewal_days} días` : ''}) x${i.quantity}`
        : `${i.product.name}${i.product.duration_days ? ` (${formatDurationForOrder(i.product.duration_days)})` : ''} x${i.quantity}`
      )
      .join(', ');
    // Modo mantenimiento: un carrito armado antes de activarlo puede traer
    // compras nuevas; se frenan acá, antes de crear el pedido. La base lo
    // rechaza igual (block_new_purchases_in_maintenance).
    if (isMaintenanceActive() && !isCartUserAdmin() && items.some((i) => !i.product.renewal)) {
      throw new Error('Estamos en mantenimiento: solo puedes pagar renovaciones. Quita las compras nuevas del carrito para continuar.');
    }
    const orderPayload = {
      user_id: user.id,
      customer_email: user.email || '',
      product_name: productNames,
      total: orderTotal,
      status: 'pending',
      notes: orderNotes,
      ...(vesQuote ? { ves_checkout_quote_id: vesQuote.id } : {}),
      // Se manda ya en el insert inicial (no solo en el UPDATE de auditoría
      // de más abajo, tras canjear el código): si el trigger que valida
      // `total` contra el catálogo mira estas columnas para saber que debe
      // esperar un total con descuento, encontrarlas en NULL en este insert
      // rechaza cualquier compra con código promocional o crédito
      // acumulado del dueño de un código, aunque el total enviado sea el
      // correcto.
      promo_code_id: appliedPromo?.codeId ?? null,
      promo_discount_percentage: effectiveDiscountPercentage,
    } as any;
    const { data: orderData, error: orderErr } = await supabase
      .from('orders')
      .insert(orderPayload)
      .select('id')
      .maybeSingle();

    if (orderErr) {
      throw new Error(`Order error: ${orderErr.message}`);
    }
    const createdOrderId: string | null = (orderData as { id: string } | null)?.id ?? null;
    createdOrderIdForCleanup = createdOrderId;
    if (vesQuote && !createdOrderId) throw new Error('No se pudo vincular la cotización al pedido');
    console.debug('[Checkout] Order created');

    // Step 2: Procesar cada item del carrito.
    // - Renovaciones: actualizar la suscripción existente.
    // - Compras nuevas: crear SIEMPRE una fila independiente por unidad (multi-instancia).
    // ⭐ RULE: Asociar receipt a cada suscripción creada en esta transacción
    const renewalItems = items.filter(i => i.product.renewal && i.product.subscription_id);
    const newOrderItems = items.filter(i => !i.product.renewal);
    const gamingItems = newOrderItems.filter(i => i.product.product_type === 'gaming_topup');
    const newStreamingItems = newOrderItems.filter(i => i.product.product_type !== 'gaming_topup');

    // Sesión/rol admin/teléfono son los mismos para todo este checkout —
    // resolverlos una vez acá evita que createNewSubscriptionInstance/
    // createGamingTopupOrder repitan esas 3 consultas por cada unidad de
    // cantidad de cada ítem (ya se validó hasPhone antes de llegar a este
    // punto, así que el teléfono ya está confirmado).
    const precheckedAuth = { currentUserId: user.id, isAdmin, hasPhone: Boolean(profilePhone) };

    const createdSubscriptionIds: string[] = [];
    const quantityDiscountRatio = vesQuote
      ? getVesCheckoutTotals(items, total, discountBreakdown ?? [], vesQuote.regular_rate, vesQuote.purchase_rate).quantityDiscountRatio
      : 0;
    // Precio real de cada suscripción creada (el que confirmó el trigger del
    // servidor, no el total del carrito) — antes payment_history.amount
    // guardaba el total COMPLETO del carrito en cada fila, así que un
    // pedido de 3 ítems dejaba 3 filas afirmando cada una haber cobrado el
    // total entero.
    const subscriptionAmountById: Record<string, number> = {};

    for (const item of newStreamingItems) {
      for (let i = 0; i < item.quantity; i++) {
        const sentCustomPrice = effectiveDiscountPercentage !== null
          ? Number((item.product.price * (1 - effectiveDiscountPercentage / 100)).toFixed(2))
          : null;
        const { data: subData, error: insertError } = await createNewSubscriptionInstance({
          userId: user.id,
          serviceName: item.product.name,
          serviceId: item.product.id,
          status: 'pending_approval',
          receiptUrl: receiptUrl,
          requestedEmail: item.product.email,
          requestedPassword: item.product.password,
          customPrice: sentCustomPrice,
          discountPercentage: effectiveDiscountPercentage,
          promoCodeId: appliedPromo?.codeId ?? null,
          purchaseDays: item.product.purchase_days ?? null,
          precheckedAuth,
        });
        if (insertError) {
          throw new Error(`No se pudo crear la suscripción: ${insertError.message}`);
        }
        if (subData?.id) {
          createdSubscriptionIds.push(subData.id);
          const unitUsd = Number((subData as { custom_price?: number | null }).custom_price ?? sentCustomPrice ?? item.product.price);
          subscriptionAmountById[subData.id] = item.product.bundle_promo_id ? unitUsd : unitUsd * (1 - quantityDiscountRatio);
          // Se registra ACÁ, unidad por unidad — no al final del loop de
          // cantidad: si la unidad 3 de 3 falla después de que la 1 y la 2
          // ya se crearon, antes esas 2 quedaban sin marcar como compradas
          // (el "succeededItemKeys.add" de más abajo nunca se alcanzaba) y
          // un reintento las volvía a crear, duplicando lo que ya existía.
          addSucceededUnits(cartItemKey(item), 1);

          // If this item is a combo service, create combo_subscription_items rows
          // so the admin modal and client dashboard can show per-service credentials.
          try {
            const { data: serviceInfo } = await supabase
              .from('services')
              .select('id, category')
              .eq('id', item.product.id)
              .maybeSingle();

            if (serviceInfo?.category === 'Combos' && serviceInfo?.id) {
              const { data: comboItemsData } = await supabase
                .from('combo_items')
                .select('included_service_id')
                .eq('combo_service_id', serviceInfo.id)
                .order('sort_order', { ascending: true });

              const includedServiceIds = (comboItemsData || [])
                .map((ci: any) => ci.included_service_id)
                .filter(Boolean);

              if (includedServiceIds.length > 0) {
                const { data: includedServices } = await supabase
                  .from('services')
                  .select('id, name')
                  .in('id', includedServiceIds);

                const serviceById = (includedServices || []).reduce(
                  (acc: Record<string, { id: string; name: string }>, s: any) => {
                    if (s?.id) acc[s.id] = s;
                    return acc;
                  },
                  {},
                );

                const comboRows = includedServiceIds.map((svcId: string, index: number) => ({
                  subscription_id: subData.id,
                  service_id: svcId,
                  service_name: serviceById[svcId]?.name ?? '',
                  sort_order: index,
                }));

                const { error: comboInsertError } = await supabase
                  .from('combo_subscription_items')
                  .insert(comboRows);

                if (comboInsertError) {
                  console.warn('[Checkout] combo_subscription_items insert warning:', comboInsertError.message);
                } else {
                  console.debug('[Checkout] Combo items created for subscription:', subData.id, '| Services:', comboRows.map(r => r.service_name).join(', '));
                }
              }
            }
          } catch (comboErr) {
            console.warn('[Checkout] Error creating combo items (non-fatal):', comboErr);
          }
        }
      }
    }

    // Recargas gaming: cada unidad es un pedido independiente (sin credenciales
    // ni vigencia), entregado manualmente por el admin al Player ID indicado.
    const createdGamingOrderIds: string[] = [];
    const gamingOrderAmountById: Record<string, number> = {};

    for (const item of gamingItems) {
      // Toda recarga gaming (topup o gift card) ya tiene margen más ajustado
      // que streaming: un código promocional completo (20-30%) encima lo
      // deja negativo, así que acá se topa igual que hace
      // `resolveLegitimateGamingUnitPrice` al recalcular el precio real —
      // si no, el pedido se crea con un precio que el servidor va a
      // rechazar por no coincidir. Este loop ya son solo items gaming
      // (`gamingItems`), streaming se procesa aparte arriba sin este tope.
      const itemDiscountPercentage = effectiveDiscountPercentage !== null
        ? Math.min(effectiveDiscountPercentage, GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE)
        : null;

      for (let i = 0; i < item.quantity; i++) {
        const sentGamingCustomPrice = itemDiscountPercentage !== null
          ? Number((item.product.price * (1 - itemDiscountPercentage / 100)).toFixed(2))
          : null;
        const { data: gamingOrderData, error: gamingInsertError } = await createGamingTopupOrder({
          userId: user.id,
          gamingProductId: item.product.gaming_product_id!,
          productName: item.product.name,
          playerId: item.product.player_id,
          serverId: item.product.server_id,
          email: item.product.email,
          category: item.product.gaming_category,
          unitPrice: item.product.price,
          customPrice: sentGamingCustomPrice,
          receiptUrl,
          expectedDiscountPercentage: itemDiscountPercentage,
          promoCodeId: appliedPromo?.codeId ?? null,
          precheckedAuth,
        });
        if (gamingInsertError) {
          throw new Error(`No se pudo crear el pedido de recarga: ${gamingInsertError.message}`);
        }
        if (gamingOrderData?.id) {
          createdGamingOrderIds.push(gamingOrderData.id);
          const confirmedAmount = (gamingOrderData as { custom_price?: number | null; unit_price?: number | null }).custom_price
            ?? (gamingOrderData as { custom_price?: number | null; unit_price?: number | null }).unit_price
            ?? sentGamingCustomPrice
            ?? item.product.price;
          gamingOrderAmountById[gamingOrderData.id] = Number(confirmedAmount);
          // Igual que en el loop de streaming: se registra unidad por
          // unidad, no recién si TODA la cantidad del ítem terminó sin
          // errores.
          addSucceededUnits(cartItemKey(item), 1);
        }
      }
    }

    // Canje del código promocional o consumo del crédito acumulado: se hace
    // SOLO acá, después de que las suscripciones/pedidos ya se crearon con
    // éxito, para no gastar un uso (ni el crédito del dueño) en una compra
    // que nunca llegó a completarse.
    let promoAuditCodeId: string | null = null;
    let promoAuditDiscountPercentage: number | null = null;
    let ownerCreditConsumedPercentage: number | null = null;

    if (!isReseller && appliedPromo && createdOrderId) {
      // Mismo criterio que en la vista previa: la franja depende solo de
      // los productos streaming, para que el % canjeado acá coincida con
      // el que se le mostró al cliente al aplicar el código.
      const redeemResult = await redeemPromoCode(appliedPromo.code, user.id, createdOrderId, streamingCount);
      if ('error' in redeemResult) {
        console.warn('[Checkout] No se pudo registrar el canje del código promocional:', redeemResult.error);
      } else {
        promoAuditCodeId = redeemResult.promoCodeId;
        promoAuditDiscountPercentage = redeemResult.discountPercentage;
      }
    } else if (!isReseller && ownerPendingDiscount > 0) {
      const consumed = await consumeOwnerPendingDiscount(user.id);
      if (consumed > 0) ownerCreditConsumedPercentage = consumed;
    }

    if (createdOrderId && (promoAuditCodeId || promoAuditDiscountPercentage !== null || ownerCreditConsumedPercentage !== null)) {
      const { error: promoUpdateErr } = await supabase
        .from('orders')
        .update({
          promo_code_id: promoAuditCodeId,
          promo_discount_percentage: promoAuditDiscountPercentage,
          owner_credit_consumed_percentage: ownerCreditConsumedPercentage,
        } as any)
        .eq('id', createdOrderId);
      if (promoUpdateErr) {
        console.warn('[Checkout] No se pudo guardar la auditoría de promoción en la orden:', promoUpdateErr.message);
      }
    }

    const purchaseExchangeRate = vesQuote?.purchase_rate ?? safeExchangeRate;
    const paymentHistoryNotes = (renewal = false) => JSON.stringify({
      payment_currency: isVES ? 'VES' : 'USD',
      total_usd: total,
      total_ves: isVES ? parseFloat(totalConvertedAmount.toFixed(2)) : null,
      exchange_rate: isVES ? (renewal ? safeExchangeRate : purchaseExchangeRate) : null,
      ...(vesQuote ? { ves_method_id: selectedMethod?.id, regular_exchange_rate: safeExchangeRate } : {}),
      transaction_type: 'multi_purchase',
      total_subscriptions: createdSubscriptionIds.length,
      total_gaming_orders: createdGamingOrderIds.length,
    });
    // Monto por fila: el precio real de ESE ítem (ya convertido a VES si
    // corresponde), no el total del carrito completo repetido en cada
    // una — antes un pedido de 3 ítems dejaba 3 filas de payment_history
    // afirmando cada una haber cobrado el total entero.
    const toRowAmount = (usdAmount: number, renewal = false) =>
      Number((usdAmount * (isVES ? (renewal ? safeExchangeRate : purchaseExchangeRate) : 1)).toFixed(2));
    const quoteOrder = vesQuote ? { ves_checkout_order_id: createdOrderId } : {};
    const promoAuditFields = {
      promo_code_id: promoAuditCodeId,
      promo_discount_percentage: promoAuditDiscountPercentage,
      owner_credit_consumed_percentage: ownerCreditConsumedPercentage,
    };
    // El gaming siempre topa el % del código/crédito a GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE
    // (ver el loop de gamingItems más arriba) — auditar ahí el % nominal
    // sin topar (promoAuditDiscountPercentage) decía, por ejemplo, "30%"
    // en una fila de gaming que en realidad solo se descontó un 5%.
    const gamingPromoAuditFields = {
      ...promoAuditFields,
      promo_discount_percentage: promoAuditDiscountPercentage !== null
        ? Math.min(promoAuditDiscountPercentage, GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE)
        : null,
    };
    // Las renovaciones NUNCA reciben código/crédito promocional — cartStore.ts
    // (getCartSubtotalsByCategory/resolveActiveDiscount) las excluye a
    // propósito del total con descuento, ya que un código busca incentivar
    // una compra nueva, no que un cliente existente siga pagando por lo
    // mismo. Auditar acá el % del pedido (promoAuditDiscountPercentage)
    // decía "20% off" en una fila cuyo monto es el precio de catálogo
    // completo — el mismo patrón de auditoría incorrecta que el gaming.
    const renewalPromoAuditFields = {
      ...promoAuditFields,
      promo_discount_percentage: null,
    };

    // Create payment_history entry for EACH suscripción/pedido en esta transacción
    // This ensures audit trail is complete and each item can be linked to receipt
    try {
      const amount = isVES ? parseFloat(totalConvertedAmount.toFixed(2)) : total;
      // Create a payment history entry for each subscription/gaming order.
      // If none were created (e.g., renewals only), create a single entry.
      const paymentHistoryEntries = [
        ...createdSubscriptionIds.map(subId => ({
          subscription_id: subId,
          user_id: user.id,
          amount: toRowAmount(subscriptionAmountById[subId] ?? total),
          receipt_url: receiptUrl,
          method: selectedMethod?.method_name || null,
          notes: paymentHistoryNotes(),
          status: 'pending_approval',
          ...quoteOrder,
          ...promoAuditFields,
        })),
        ...createdGamingOrderIds.map(orderId => ({
          gaming_order_id: orderId,
          user_id: user.id,
          amount: toRowAmount(gamingOrderAmountById[orderId] ?? total),
          receipt_url: receiptUrl,
          method: selectedMethod?.method_name || null,
          notes: paymentHistoryNotes(),
          status: 'pending_approval',
          ...quoteOrder,
          ...gamingPromoAuditFields,
        })),
      ];

      // Si el carrito es SOLO renovaciones, esas dejan su propia fila en el
      // loop de más abajo (marcada is_renewal, ligada a su suscripción) —
      // sin este chequeo de renewalItems, este fallback genérico se sumaba
      // ADEMÁS de esas filas, duplicando el pago en el historial.
      if (paymentHistoryEntries.length === 0 && renewalItems.length === 0) {
        paymentHistoryEntries.push({
          subscription_id: null,
          user_id: user.id,
          amount,
          receipt_url: receiptUrl,
          method: selectedMethod?.method_name || null,
          notes: paymentHistoryNotes(),
          status: 'pending_approval',
          ...quoteOrder,
          ...promoAuditFields,
        } as any);
      }

      if (paymentHistoryEntries.length > 0) {
        const { error: phErr } = await supabase.from('payment_history').insert(paymentHistoryEntries as any);
        if (phErr) throw phErr;
      }
    } catch (phErr) {
      console.warn('[Checkout] payment_history insert failed:', phErr);
      if (vesQuote) {
        throw new Error('No se pudo registrar el comprobante en bolívares. Contacta a soporte con tu comprobante');
      }
    }

    // Renovaciones: se procesan una por una, y la fila de payment_history de
    // CADA UNA (marcada is_renewal, ligada a su suscripción) se inserta
    // recién DESPUÉS de confirmar que esa renovación en particular se
    // aplicó — antes se insertaban las N filas de renovación de una, ANTES
    // de este loop, así que una falla a mitad de camino (item 2 de 2) dejaba
    // un registro de "pago" para una renovación que en realidad nunca se
    // llegó a aplicar. Cada renovación exitosa también se agrega a
    // succeededUnitsByKey (antes ninguna se agregaba nunca): sin esto, un
    // reintento tras la falla de un ítem volvía a renovar (extender de
    // nuevo la vigencia) los que ya se habían renovado con éxito.
    for (const item of renewalItems) {
      const subscriptionId = item.product.subscription_id!;
      const { error: updateError } = await renewExistingSubscription(subscriptionId);
      if (updateError) {
        throw new Error(`Renewal update error: ${updateError.message}`);
      }
      try {
        const renewalPaymentRow = {
          subscription_id: subscriptionId,
          user_id: user.id,
          amount: toRowAmount(item.product.price * item.quantity * (item.product.bundle_promo_id ? 1 : 1 - quantityDiscountRatio), true),
          receipt_url: receiptUrl,
          method: selectedMethod?.method_name || null,
          notes: paymentHistoryNotes(true),
          status: 'pending_approval',
          is_renewal: true,
          ...quoteOrder,
          ...renewalPromoAuditFields,
        };
        // Tiempo de renovación distinto del plan de la suscripción, elegido en
        // el carrito (PlanDurationSelector): validate_payment_amount valida el
        // monto contra ese tiempo y approvePayment suma esos días.
        const renewalChoice = item.product.renewal_days
          ? { renewal_days: item.product.renewal_days, renewal_service_id: item.product.renewal_service_id ?? null }
          : {};
        let { error: renewalPhErr } = await supabase.from('payment_history').insert({
          ...renewalPaymentRow,
          ...renewalChoice,
        } as never);
        if (renewalPhErr && item.product.renewal_days && isSchemaCacheMissingColumnError(renewalPhErr)) {
          ({ error: renewalPhErr } = await supabase.from('payment_history').insert(renewalPaymentRow as never));
        }
        if (renewalPhErr) throw renewalPhErr;
      } catch (renewalPhErr) {
        console.warn('[Checkout] payment_history (renovación) insert failed:', renewalPhErr);
        if (vesQuote) {
          addSucceededUnits(cartItemKey(item), item.quantity);
          throw new Error('No se pudo registrar el comprobante de la renovación. Contacta a soporte con tu comprobante');
        }
      }
      addSucceededUnits(cartItemKey(item), item.quantity);
    }

    // Refresh Supabase session to recognize new permissions
    await supabase.auth.refreshSession();

    // Step 3: Build the WhatsApp confirmation message
    const message = await buildCheckoutConfirmationMessage({
      user,
      isVES,
      total,
      totalConvertedAmount,
      safeExchangeRate,
      purchaseExchangeRate,
      rateSavingsVes: vesQuote
        ? getVesCheckoutTotals(items, total, discountBreakdown ?? [], safeExchangeRate, purchaseExchangeRate).savingsVes : 0,
      renewalItems,
      newStreamingItems,
      gamingItems,
      discountBreakdown,
      paypalFeeAmount,
    });

    return { whatsappUrl: getWhatsAppUrl(message, await loadBusinessWhatsAppNumber()) };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Error desconocido';
    console.error('[Checkout] Error:', err);

    // Keep an order with a partial VES checkout so the already created
    // purchases and their rates can still be reconciled by support.
    if (createdOrderIdForCleanup && (!vesQuote || succeededUnitsByKey.size === 0)) {
      const { error: cleanupErr } = await supabase.from('orders').delete().eq('id', createdOrderIdForCleanup);
      if (cleanupErr) {
        console.warn('[Checkout] No se pudo limpiar la orden huérfana tras el error:', cleanupErr.message);
      }
    }

    throw new CheckoutSubmissionError(errorMessage, succeededUnitsByKey);
  }
}
