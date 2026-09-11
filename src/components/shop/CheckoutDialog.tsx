import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, CreditCard, ImageIcon, CheckCircle2 as CheckCircle, Check, Copy, ExternalLink } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { createNewSubscriptionInstance, renewExistingSubscription } from '@/lib/subscriptionManager';
import { createGamingTopupOrder } from '@/lib/gamingTopupManager';
import { GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE } from '@/lib/gamingPricing';
import { getEffectiveDiscountPercentage } from '@/store/cartStore';
import { fetchProfileWhatsAppPhone } from '@/lib/profilePhone';
import { acquireCheckoutLock, releaseCheckoutLock } from '@/lib/cartPersistence';
import { WhatsAppRequiredModal } from './WhatsAppRequiredModal';
import PaymentMethods, { PaymentMethod as PMType } from './PaymentMethods';
import PaymentDetailsCard from './PaymentDetailsCard';
import { canSubmitCheckout, getCheckoutActionLabel } from './checkoutFlow';
import { useAuth } from '@/hooks/useAuth';
import { useCart } from '@/hooks/useCart';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { useCurrencyConverter, shouldUseVES } from '@/hooks/useCurrencyConverter';
import { useCurrency } from '@/context/CurrencyContext';
import { getWhatsAppUrl } from '@/lib/whatsapp';
import { formatDurationLabel } from '@/lib/durationVariants';
import useResellerPrice from '@/hooks/useResellerPrice';
import {
  previewPromoCode,
  redeemPromoCode,
  getOwnerPendingDiscount,
  consumeOwnerPendingDiscount,
  PROMO_REASON_MESSAGES,
} from '@/lib/promoCodes';

const CHECKOUT_SESSION_KEY = 'vortex_checkout_session_state_v1';

/** Correo/Pay ID personal de Binance donde reciben los pagos. */
export const BINANCE_PAY_ID = 'fg30606212@gmail.com';
/** Enlace para abrir la app/web de Binance Pay (sin monto prellenado). */
export const BINANCE_PAY_APP_URL = 'https://www.binance.com/es/my/payment/send';

/**
 * Detecta un sistema operativo móvil real (no solo viewport angosto).
 * En Android/iOS este link es un universal link que el propio SO intercepta
 * para abrir la app de Binance en vez de la web, pero solo si la navegación
 * es en la misma pestaña — abierto con target="_blank" el SO no siempre
 * dispara ese intercambio y termina cayendo a la versión web.
 */
export const isMobileOS = () =>
  typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Detecta el método "Binance Pay" (cuenta personal, verificación manual). */
export const isBinancePayMethod = (method?: { method_type?: string; method_name?: string } | null) => {
  if (!method) return false;
  const raw = `${method.method_type ?? ''} ${method.method_name ?? ''}`
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  return /binance[\s_-]*pay/.test(raw);
};

interface PersistedCheckoutState {
  selectedMethod: PMType | null;
  receiptUrl: string | null;
  currency: 'USD' | 'VES';
}

const loadPersistedCheckoutState = (): PersistedCheckoutState | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(CHECKOUT_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedCheckoutState;
  } catch (error) {
    console.warn('[Checkout] Error leyendo estado persistido:', error);
    return null;
  }
};

const savePersistedCheckoutState = (state: PersistedCheckoutState) => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(CHECKOUT_SESSION_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn('[Checkout] Error guardando estado persistido:', error);
  }
};

const clearPersistedCheckoutState = () => {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(CHECKOUT_SESSION_KEY);
};

interface CheckoutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CheckoutDialog = ({ open, onOpenChange }: CheckoutDialogProps) => {
  const { user, isAdmin } = useAuth();
  const { items, count, streamingCount, promoEligibleCount, total, discount, discountSettings, effectiveDiscountPercentage: cartEffectiveDiscountPercentage, clear, removeItem, refreshPrices, setPromoOverride } = useCart();
  const { isReseller, loading: resellerPriceLoading, getPrice: getResellerPrice } = useResellerPrice();
  const { currency, setCurrency, refreshRate, convertToVES, formatMoney } = useCurrency();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<PMType | null>(null);
  const [pendingMethod, setPendingMethod] = useState<PMType | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [profilePhone, setProfilePhone] = useState<string | null>(null);
  const [phoneLoading, setPhoneLoading] = useState(false);
  const [showWhatsAppGate, setShowWhatsAppGate] = useState(false);
  const [ownerPendingDiscount, setOwnerPendingDiscount] = useState(0);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoChecking, setPromoChecking] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; codeId: string; discountPercentage: number } | null>(null);
  const isBinancePay = isBinancePayMethod(selectedMethod);
  const {
    amount: totalConvertedAmount,
    formatted: totalConvertedFormatted,
    isVES,
    exchangeRate: safeExchangeRate,
  } = useCurrencyConverter(total, selectedMethod);

  useEffect(() => {
    if (!open) return;

    const restoreState = () => {
      const persisted = loadPersistedCheckoutState();
      if (persisted) {
        setSelectedMethod(persisted.selectedMethod);
        setReceiptUrl(persisted.receiptUrl);
        setReceiptPreview(persisted.receiptUrl);
        setCurrency(persisted.currency);
      } else {
        // Sin estado persistido (recién cerrado y limpiado, o primera vez):
        // el diálogo nunca se desmonta, así que si no se resetean acá estos
        // campos quedan con el valor de la sesión anterior en memoria.
        setSelectedMethod(null);
        setReceiptFile(null);
        setReceiptPreview(null);
        setReceiptUrl(null);
        setCurrency('USD');
      }
    };

    restoreState();
    refreshRate().catch((error) => {
      console.warn('[Checkout] Error refrescando la tasa de cambio:', error);
    });
  }, [open, setCurrency, refreshRate]);

  useEffect(() => {
    if (!open) return;
    // Espera a que se resuelva con certeza el rol y, si es reseller, su
    // precio configurado (useResellerPrice, una sola consulta desde que
    // useAuth ya sabe el rol) antes de revalidar precios. Si no se espera,
    // esto corre primero con el precio de cliente normal y luego otra vez
    // con el del reseller apenas termina de cargar — la función debe
    // llamarse una sola vez, ya con el dato correcto.
    if (resellerPriceLoading) return;

    // El carrito puede tener precios de hace horas (localStorage); se
    // resincroniza con el catálogo antes de mostrar el monto a pagar para
    // que el pedido nunca se rechace por un precio desactualizado. Para un
    // reseller, se resincroniza contra SU precio (no el de cliente normal).
    refreshPrices(isReseller ? getResellerPrice : undefined).then((changed) => {
      if (changed) {
        toast.info('Actualizamos el precio de tu carrito según el catálogo vigente.');
      }
    }).catch((error) => {
      console.warn('[Checkout] Error revalidando precios del carrito:', error);
    });
  }, [open, resellerPriceLoading, refreshPrices, isReseller, getResellerPrice]);

  const hasMountedRef = React.useRef(false);
  const isSubmittingRef = React.useRef(false);

  useEffect(() => {
    if (!open) return;
    savePersistedCheckoutState({
      selectedMethod,
      receiptUrl,
      currency,
    });
  }, [open, selectedMethod, receiptUrl, currency]);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }

    if (!open) {
      clearPersistedCheckoutState();
      isSubmittingRef.current = false;
      // El código/crédito aplicado es de un solo intento de checkout — no se
      // persiste entre aperturas (los códigos son de un solo uso por cliente).
      setPromoOverride(null);
      setPromoCodeInput('');
      setAppliedPromo(null);
      setPromoChecking(false);
    }
  }, [open, setPromoOverride]);

  useEffect(() => {
    // Si el cliente navega fuera del carrito (o de cualquier pantalla que
    // monte este diálogo) sin cerrarlo explícitamente, React desmonta el
    // componente sin pasar por el efecto de arriba (que solo limpia en la
    // transición open: true → false). Sin este cleanup, el método de pago
    // quedaba en sessionStorage y reaparecía solo al volver al carrito en la
    // misma pestaña. Un F5 real no dispara este cleanup — el navegador
    // destruye el runtime de JS antes de que React llegue a ejecutarlo — así
    // que refrescar a mitad de un checkout en curso sigue funcionando igual.
    return () => {
      clearPersistedCheckoutState();
    };
  }, []);

  useEffect(() => {
    // Cargar teléfono del perfil cuando se abre el dialog
    const loadPhone = async () => {
      if (!open || !user) return;
      setPhoneLoading(true);
      try {
        const phone = await fetchProfileWhatsAppPhone(user.id);
        setProfilePhone(phone);
      } catch (err) {
        console.warn('[Checkout] Error fetching profile phone', err);
        setProfilePhone(null);
      } finally {
        setPhoneLoading(false);
      }
    };
    loadPhone();
  }, [open, user]);

  useEffect(() => {
    // Crédito acumulado del dueño de un código promocional: se aplica solo y
    // automático en su próxima compra, sin que tenga que escribir nada. Solo
    // aplica a clientes normales — un reseller ya compra a su propio precio.
    if (!open || !user || isReseller) {
      setOwnerPendingDiscount(0);
      return;
    }
    let active = true;
    getOwnerPendingDiscount(user.id).then((pct) => {
      if (!active) return;
      setOwnerPendingDiscount(pct);
      if (pct > 0) setPromoOverride({ type: 'owner_credit', percentage: pct });
    });
    return () => { active = false; };
  }, [open, user, isReseller, setPromoOverride]);

  const handleApplyPromo = async () => {
    const code = promoCodeInput.trim();
    if (!code || !user) return;
    // Los códigos promocionales son solo para compras nuevas, nunca para
    // renovaciones (promoEligibleCount ya las excluye, ver
    // getCartPromoEligibleCount() en cartStore.ts — a diferencia de
    // streamingCount, esta sí cuenta gaming/gift cards, que también reciben
    // descuento vía getCartDiscount()). Sin esto, un carrito de solo
    // renovaciones igual canjearía el código (gastando el único uso que
    // tiene ese cliente) sin que el descuento termine aplicándose a nada.
    if (promoEligibleCount <= 0) {
      toast.error('Los códigos promocionales no aplican a renovaciones. Agrega un servicio nuevo al carrito para poder usarlo.');
      return;
    }
    setPromoChecking(true);
    try {
      // La franja 20%/30% del código se decide por cantidad de productos
      // streaming, no por el total del carrito — un gaming/gift card sumado
      // al lado no debe subir a nadie de franja (igual queda topado aparte).
      const result = await previewPromoCode(code, user.id, streamingCount);
      if ('error' in result) {
        toast.error(result.error);
        return;
      }
      if (!result.valid || !result.promoCodeId || result.discountPercentage === null) {
        toast.error(PROMO_REASON_MESSAGES[result.reason ?? ''] || 'Código inválido');
        return;
      }
      setAppliedPromo({ code, codeId: result.promoCodeId, discountPercentage: result.discountPercentage });
      setPromoOverride({ type: 'code', codeId: result.promoCodeId });
      // % real ya aplicado (no el nominal del código): en carritos con gaming
      // o gift cards difieren porque esa parte queda topada, y prometerle acá
      // el % crudo del código es justo lo que generaba la confusión.
      toast.success(`Código aplicado: ${getEffectiveDiscountPercentage()}% de descuento`);
    } finally {
      setPromoChecking(false);
    }
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    setPromoCodeInput('');
    setPromoOverride(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Solo se permiten imágenes');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('La imagen no debe superar 5MB');
      return;
    }

    setReceiptFile(file);
    setReceiptPreview(URL.createObjectURL(file));

    // Upload to storage
    if (!user) return;
    setUploading(true);
    try {
      const ext = file.name.split('.').pop();
      const path = `${user.id}/${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('receipts').upload(path, file);
      if (error) {
        toast.error('Error subiendo comprobante');
        setReceiptFile(null);
        setReceiptPreview(null);
        return;
      }
      const { data: urlData } = supabase.storage.from('receipts').getPublicUrl(path);
      setReceiptUrl(urlData.publicUrl);
      toast.success('Comprobante cargado');
    } catch (err) {
      console.error('[Checkout] Error subiendo comprobante:', err);
      toast.error('Error subiendo comprobante');
      setReceiptFile(null);
      setReceiptPreview(null);
    } finally {
      setUploading(false);
    }
  };

  const handleConfirm = async () => {
    // Mutex guard: prevents double-submission even if state hasn't re-rendered yet
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    // Si algo falla a mitad de camino (después de crear la orden, mientras se
    // crean las suscripciones/pedidos gaming), el catch de más abajo usa
    // estas dos variables para: (a) borrar la orden huérfana que quedó sin
    // nada asociado, y (b) sacar del carrito solo los ítems que sí se
    // llegaron a comprar, para que un reintento no los duplique.
    let createdOrderIdForCleanup: string | null = null;
    const succeededItemKeys = new Set<string>();
    const cartItemKey = (item: { product: { cart_key?: string; id: string } }) => item.product.cart_key ?? item.product.id;

    // Quick validation
    if (!user || !user.id) {
      isSubmittingRef.current = false;
      toast.error('Debes iniciar sesión para confirmar tu compra');
      navigate('/auth', { state: { from: '/cart' } });
      return;
    }

    // Sin WhatsApp cargado no se puede confirmar: se pide antes de seguir.
    if (!phoneLoading && !hasPhone) {
      isSubmittingRef.current = false;
      setShowWhatsAppGate(true);
      return;
    }

    if (!items || items.length === 0) {
      isSubmittingRef.current = false;
      toast.error('Tu carrito está vacío');
      return;
    }

    if (!selectedMethod) {
      isSubmittingRef.current = false;
      toast.error('Selecciona un método de pago');
      return;
    }

    // SECURITY: Require receipt before confirming (también en Binance Pay:
    // la cuenta es personal, así que la verificación es manual).
    if (!receiptUrl) {
      isSubmittingRef.current = false;
      toast.error('Debes subir el comprobante de pago antes de confirmar.');
      return;
    }

    // Mutex entre pestañas: si el cliente tiene el checkout abierto en dos
    // pestañas del mismo navegador y confirma en ambas casi al mismo
    // tiempo, isSubmittingRef (por pestaña) no alcanza a evitar la
    // duplicación — localStorage sí es compartido entre pestañas.
    if (!acquireCheckoutLock(user.id)) {
      isSubmittingRef.current = false;
      toast.error('Ya hay una compra en proceso en otra pestaña. Esperá a que termine antes de reintentar.', { duration: 6000 });
      return;
    }

    // RATE LIMITING: Max 2 pending orders without receipt per user
    // This check runs only when no receipt is uploaded in this session
    try {
      const { data: pendingOrders } = await supabase
        .from('payment_history')
        .select('id')
        .eq('user_id', user.id)
        .is('receipt_url', null)
        .eq('status', 'pending_approval');

      if ((pendingOrders?.length ?? 0) >= 2) {
        isSubmittingRef.current = false;
        releaseCheckoutLock(user.id);
        toast.error(
          'Tienes 2 órdenes pendientes sin comprobante. Envía tu comprobante por WhatsApp antes de realizar una nueva compra.',
          { duration: 6000 }
        );
        return;
      }
    } catch {
      // non-fatal: allow if check fails
    }

    setSubmitting(true);
    try {
      console.debug('[Checkout] Starting order creation');
      
      // Step 1: Create order
      const formatDurationForOrder = (days?: number) => formatDurationLabel(days ?? 30);
      // `total` (useCart) ya refleja el precio de reseller correcto: cada
      // item se agrega al carrito con getResellerPrice ya aplicado (o se
      // corrige acá arriba vía refreshPrices/getResellerPrice antes de
      // pagar), y el descuento automático por cantidad -si corresponde a
      // resellers, ver discountSettings.appliesToResellers- ya está
      // restado. Antes acá se recalculaba aparte con
      // getResellerPrice(item.product.id, item.product.price), lo que
      // podía descontar dos veces (el precio ya venía ajustado) y siempre
      // ignoraba el descuento por cantidad, cobrándole de más al reseller
      // sin que el total mostrado en pantalla coincidiera con el enviado.
      const orderTotal = total;
      const orderNotes = isReseller ? `reseller_price:${Number(orderTotal.toFixed(2))}` : undefined;

      // Código promocional o crédito acumulado del dueño de un código: nunca
      // para resellers (ya compran a su propio precio configurado).
      const effectiveDiscountPercentage = isReseller
        ? null
        : appliedPromo
          ? appliedPromo.discountPercentage
          : (ownerPendingDiscount > 0 ? ownerPendingDiscount : null);

      const productNames = items
        .map(i => i.product.renewal
          ? `${i.product.name} (Renovación: ${i.product.unique_service_id || i.product.subscription_id}) x${i.quantity}`
          : `${i.product.name}${i.product.duration_days ? ` (${formatDurationForOrder(i.product.duration_days)})` : ''} x${i.quantity}`
        )
        .join(', ');
      const orderPayload = {
        user_id: user.id,
        customer_email: user.email || '',
        product_name: productNames,
        total: orderTotal,
        status: 'pending',
        notes: orderNotes,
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
      // cantidad de cada ítem (ya se validó hasPhone más arriba, antes de
      // llegar a este punto, así que el teléfono ya está confirmado).
      const precheckedAuth = { currentUserId: user.id, isAdmin, hasPhone: Boolean(profilePhone) };

      const createdSubscriptionIds: string[] = [];
      // Precio real de cada suscripción creada (el que confirmó el
      // trigger del servidor, no el total del carrito) — antes
      // payment_history.amount guardaba el total COMPLETO del carrito en
      // cada fila, así que un pedido de 3 ítems dejaba 3 filas afirmando
      // cada una haber cobrado el total entero.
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
            durationDays: item.product.duration_days ?? 30,
            receiptUrl: receiptUrl,
            requestedEmail: item.product.email,
            customPrice: sentCustomPrice,
            discountPercentage: effectiveDiscountPercentage,
            promoCodeId: appliedPromo?.codeId ?? null,
            precheckedAuth,
          });
          if (insertError) {
            throw new Error(`No se pudo crear la suscripción: ${insertError.message}`);
          }
          if (subData?.id) {
            createdSubscriptionIds.push(subData.id);
            subscriptionAmountById[subData.id] = Number((subData as { custom_price?: number | null }).custom_price ?? sentCustomPrice ?? item.product.price);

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
        // Todas las unidades de este ítem se crearon sin errores: si algo
        // falla más adelante (otro ítem, el canje del código, etc.), este ya
        // no debe volver a comprarse en un reintento.
        succeededItemKeys.add(cartItemKey(item));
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
          }
        }
        succeededItemKeys.add(cartItemKey(item));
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

      // Create payment_history entry for EACH suscripción/pedido en esta transacción
      // This ensures audit trail is complete and each item can be linked to receipt
      try {
        const paymentHistoryNotes = JSON.stringify({
          payment_currency: isVES ? 'VES' : 'USD',
          total_usd: total,
          total_ves: isVES ? parseFloat(totalConvertedAmount.toFixed(2)) : null,
          exchange_rate: isVES ? safeExchangeRate : null,
          transaction_type: 'multi_purchase',
          total_subscriptions: createdSubscriptionIds.length,
          total_gaming_orders: createdGamingOrderIds.length,
        });

        const amount = isVES ? parseFloat(totalConvertedAmount.toFixed(2)) : total;
        // Monto por fila: el precio real de ESE ítem (ya convertido a VES si
        // corresponde), no el total del carrito completo repetido en cada
        // una — antes un pedido de 3 ítems dejaba 3 filas de payment_history
        // afirmando cada una haber cobrado el total entero.
        const toRowAmount = (usdAmount: number) => isVES ? parseFloat((usdAmount * safeExchangeRate).toFixed(2)) : parseFloat(usdAmount.toFixed(2));

        // Create a payment history entry for each subscription/gaming order.
        // If none were created (e.g., renewals only), create a single entry.
        const promoAuditFields = {
          promo_code_id: promoAuditCodeId,
          promo_discount_percentage: promoAuditDiscountPercentage,
          owner_credit_consumed_percentage: ownerCreditConsumedPercentage,
        };
        const paymentHistoryEntries = [
          ...createdSubscriptionIds.map(subId => ({
            subscription_id: subId,
            user_id: user.id,
            amount: toRowAmount(subscriptionAmountById[subId] ?? total),
            receipt_url: receiptUrl,
            method: selectedMethod?.method_name || null,
            notes: paymentHistoryNotes,
            status: 'pending_approval',
            ...promoAuditFields,
          })),
          ...createdGamingOrderIds.map(orderId => ({
            gaming_order_id: orderId,
            user_id: user.id,
            amount: toRowAmount(gamingOrderAmountById[orderId] ?? total),
            receipt_url: receiptUrl,
            method: selectedMethod?.method_name || null,
            notes: paymentHistoryNotes,
            status: 'pending_approval',
            ...promoAuditFields,
          })),
        ];

        if (paymentHistoryEntries.length === 0) {
          paymentHistoryEntries.push({
            subscription_id: null,
            user_id: user.id,
            amount,
            receipt_url: receiptUrl,
            method: selectedMethod?.method_name || null,
            notes: paymentHistoryNotes,
            status: 'pending_approval',
            ...promoAuditFields,
          } as any);
        }

        const { error: phErr } = await supabase.from('payment_history').insert(paymentHistoryEntries as any);
        if (phErr) console.warn('[Checkout] payment_history insert warning:', phErr.message);
      } catch (phErr) {
        console.warn('[Checkout] payment_history insert failed:', phErr);
      }

      for (const item of renewalItems) {
        const subscriptionId = item.product.subscription_id!;
        const { error: updateError } = await renewExistingSubscription(subscriptionId);
        if (updateError) {
          throw new Error(`Renewal update error: ${updateError.message}`);
        }
      }

      // Refresh Supabase session to recognize new permissions
      await supabase.auth.refreshSession();

      // Step 3: Send WhatsApp & clear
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
      
      let message = '';
      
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

        message = `♻️ ¡RENOVACIÓN PENDIENTE! ♻️

Hola Vortex, mi renovación se ha procesado.

📌 DETALLE DEL SERVICIO:
${renewalDetails}`;
      } else {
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

        const gamingBlock = gamingItems.length > 0 ? `\n🎮 *Recargas gaming:*\n${gamingList}` : '';

        message = `🛒 *NUEVA COMPRA RECIBIDA*

👤 *Cliente:* ${displayName}
📺 *Servicio:* ${serviceList || 'Ver detalle abajo'}${gamingBlock}
💰 *Monto:* ${monto}
${comprobante}`;
      }
      
      const whatsappUrl = getWhatsAppUrl(message);

      clear();
      onOpenChange(false);
      toast.success('✅ Pedido registrado. Envía tu comprobante por WhatsApp.');

      // Navegar al panel correspondiente después de la compra/renovación:
      // un reseller no tiene "suscripciones propias" en /dashboard, su panel
      // real es /reseller.
      navigate(isReseller ? '/reseller' : '/dashboard', { replace: false });
      
      if (typeof window !== 'undefined') {
        setTimeout(() => {
          window.location.href = whatsappUrl;
        }, 100);
      }
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Error desconocido';
      console.error('[Checkout] Error:', err);

      // La orden ya insertada no tiene ninguna fila que la referencie por FK
      // (subscriptions/gaming_topup_orders no guardan order_id), así que
      // borrarla acá es seguro y evita dejarla huérfana en 'pending' sin
      // nada asociado, imposible de aprobar desde el admin.
      if (createdOrderIdForCleanup) {
        const { error: cleanupErr } = await supabase.from('orders').delete().eq('id', createdOrderIdForCleanup);
        if (cleanupErr) {
          console.warn('[Checkout] No se pudo limpiar la orden huérfana tras el error:', cleanupErr.message);
        }
      }

      // Sacar del carrito lo que ya se compró con éxito antes del error, para
      // que un reintento no vuelva a crear una segunda instancia del mismo
      // producto — solo queda en el carrito lo que falló o nunca se llegó a
      // intentar.
      succeededItemKeys.forEach((key) => removeItem(key));

      toast.error(
        succeededItemKeys.size > 0
          ? `❌ ${errorMessage} — la parte de tu pedido que sí se procesó ya se sacó del carrito; el resto sigue ahí para reintentar.`
          : `❌ ${errorMessage}`,
        { duration: 7000 },
      );
    } finally {
      setSubmitting(false);
      isSubmittingRef.current = false;
      releaseCheckoutLock(user.id);
    }
  };

  const selected = selectedMethod;
  const hasPhone = Boolean(profilePhone);
  const canSubmit = canSubmitCheckout({ selectedMethod, submitting, uploading });
  const confirmLabel = getCheckoutActionLabel({ phoneLoading, hasPhone, receiptUrl });
  const servicesLabel = `${items.length} servicio${items.length !== 1 ? 's' : ''}`;
  const totalVesAlways = formatMoney(convertToVES(total), 'VES');

  const handleCopyAmount = () => {
    navigator.clipboard.writeText(totalConvertedAmount.toFixed(2));
    toast.success('¡Monto copiado!');
  };

  const handleChangeMethod = () => {
    setPendingMethod(selectedMethod);
    setSelectedMethod(null);
    setReceiptFile(null);
    setReceiptPreview(null);
    setReceiptUrl(null);
    setCurrency('USD');
  };

  const STEPS = [
    { key: 'metodo', label: 'Método' },
    { key: 'comprobante', label: 'Comprobante' },
    { key: 'confirmacion', label: 'Confirmación' },
  ];
  const activeStepIndex = selectedMethod ? 1 : 0;

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        suppressHydrationWarning
        className="glass border-border sm:rounded-2xl max-w-xl w-[calc(100%-2rem)] max-h-[85vh] overflow-y-auto"
        style={{ background: '#0d0d1a', color: '#fff' }}
      >
        {/* If user is not logged in, show locked view and hide payment details */}
        {!user ? (
          <div className="py-8 px-6 flex flex-col items-center gap-4 text-center">
            <svg className="w-12 h-12 text-primary" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
              <path d="M12 15a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" fill="currentColor" />
              <path d="M7 10V8a5 5 0 1110 0v2h1a1 1 0 011 1v8a1 1 0 01-1 1H6a1 1 0 01-1-1v-8a1 1 0 011-1h1zm2 0h6V8a3 3 0 10-6 0v2z" fill="currentColor" />
            </svg>
            <h2 className="font-display text-lg">Inicia sesión para continuar</h2>
            <p className="text-sm text-muted-foreground">Necesitas una cuenta para completar tu compra.</p>

            <div className="w-full flex gap-3 mt-2">
              <button
                onClick={() => { onOpenChange(false); navigate('/auth', { state: { from: '/cart' } }); }}
                className="flex-1 py-3 rounded-xl font-semibold text-sm bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
              >
                Iniciar sesión
              </button>
              <button
                onClick={() => { onOpenChange(false); navigate('/auth', { state: { from: '/cart', register: true } }); }}
                className="flex-1 py-3 rounded-xl font-semibold text-sm border border-border text-foreground bg-transparent hover:bg-secondary/5 transition-colors"
              >
                Crear cuenta
              </button>
            </div>
          </div>
        ) : (
          <>
            <DialogHeader>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
                  <CreditCard className="w-5 h-5 text-primary" />
                </div>
                <div className="min-w-0">
                  <DialogTitle className="font-display text-lg leading-tight">Confirmar pago</DialogTitle>
                  <DialogDescription className="text-xs">
                    {selectedMethod ? 'Paga por fuera y sube el comprobante' : 'Elige tu método de pago'}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="flex items-center">
              {STEPS.map((step, idx) => {
                const status = idx < activeStepIndex ? 'done' : idx === activeStepIndex ? 'active' : 'upcoming';
                return (
                  <div key={step.key} className={`flex items-center ${idx < STEPS.length - 1 ? 'flex-1' : ''}`}>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                          status === 'done'
                            ? 'bg-emerald-500 text-white'
                            : status === 'active'
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-secondary border border-border text-muted-foreground'
                        }`}
                      >
                        {status === 'done' ? <Check className="w-3 h-3" /> : idx + 1}
                      </div>
                      <span
                        className={`text-[10px] sm:text-xs font-medium whitespace-nowrap ${
                          status === 'upcoming' ? 'text-muted-foreground' : 'text-foreground'
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>
                    {idx < STEPS.length - 1 && (
                      <div className={`h-px flex-1 mx-2 ${status === 'done' ? 'bg-emerald-500/50' : 'bg-border'}`} />
                    )}
                  </div>
                );
              })}
            </div>

            {!isReseller && (
              <div className="rounded-xl border border-border bg-secondary/30 p-3">
                {ownerPendingDiscount > 0 ? (
                  <p className="text-xs text-emerald-300">
                    🎁 Tienes un {cartEffectiveDiscountPercentage}% de descuento acumulado — se aplicará automáticamente en esta compra.
                  </p>
                ) : appliedPromo ? (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-emerald-300">
                      ✓ Código "{appliedPromo.code}" aplicado: {cartEffectiveDiscountPercentage}% de descuento
                    </p>
                    <button
                      type="button"
                      onClick={handleRemovePromo}
                      className="shrink-0 text-xs text-muted-foreground underline hover:text-foreground"
                    >
                      Quitar
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {discount > 0 && (
                      <p className="text-xs text-emerald-300">
                        🛍️ Descuento por {discountSettings.minItems}+ servicios aplicado: {cartEffectiveDiscountPercentage}% ({formatMoney(discount, 'USD')})
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        value={promoCodeInput}
                        onChange={(e) => setPromoCodeInput(e.target.value)}
                        placeholder="¿Tienes un código promocional?"
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-secondary text-xs border border-border focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                      />
                      <button
                        type="button"
                        onClick={handleApplyPromo}
                        disabled={!promoCodeInput.trim() || promoChecking}
                        className="shrink-0 px-3 py-2 rounded-lg bg-secondary/70 hover:bg-secondary text-xs font-semibold border border-border disabled:opacity-50 transition-colors"
                      >
                        {promoChecking ? 'Verificando...' : 'Aplicar'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!selectedMethod ? (
              <div className="space-y-4">
                <PaymentMethods
                  selectedId={pendingMethod?.id ?? null}
                  onSelect={(m) => setPendingMethod(m)}
                />

                <div className="rounded-xl border border-border bg-secondary/30 p-4">
                  <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-widest mb-1">
                    Total a pagar
                  </p>
                  <p className="font-display font-bold text-2xl gold-text">{formatMoney(total, 'USD')}</p>
                  <p className="text-xs text-muted-foreground mt-1">{totalVesAlways} a la tasa de hoy</p>
                </div>
              </div>
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={selectedMethod.id}
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-4"
                >
                  {selected && (
                    <PaymentDetailsCard
                      methodName={selected.method_name}
                      methodType={selected.method_type}
                      accountInfo={selected.account_info}
                      instructions={selected.instructions}
                      onChangeMethod={handleChangeMethod}
                    />
                  )}

                  <div className="rounded-xl border border-border bg-secondary/30 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-widest mb-1">
                          Monto exacto a transferir
                        </p>
                        <p className="font-display font-bold text-2xl gold-text truncate">{totalConvertedFormatted}</p>
                        {isVES && (
                          <p className="text-xs text-muted-foreground mt-1">Equivalente a ${total.toFixed(2)}</p>
                        )}
                      </div>
                      <button
                        onClick={handleCopyAmount}
                        className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-secondary/70 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copiar monto
                      </button>
                    </div>
                  </div>

                  {/* Binance Pay: cuenta personal, verificación manual */}
                  {isBinancePay && (
                    <div className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 space-y-3">
                      <p className="text-sm font-semibold text-amber-200">Pagar con Binance Pay</p>
                      <p className="text-xs text-muted-foreground">
                        Abre Binance, envía el monto en USDT al Pay ID indicado arriba y luego sube la captura
                        del comprobante. Verificamos el pago y entregamos tus credenciales.
                      </p>
                      <a
                        href={BINANCE_PAY_APP_URL}
                        {...(isMobileOS() ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-400/20 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Abrir Binance
                      </a>
                    </div>
                  )}
                  {(
                  /* Receipt upload */
                  <div>
                    <p className="text-xs font-medium mb-2">Comprobante</p>
                    {receiptPreview ? (
                      <div className="relative">
                        <img src={receiptPreview} alt="Comprobante" className="w-full h-28 object-cover rounded-xl" />
                        {uploading && (
                          <div className="absolute inset-0 flex items-center justify-center bg-background/60 rounded-xl">
                            <Loader2 className="w-5 h-5 animate-spin text-primary" />
                          </div>
                        )}
                        {receiptUrl && (
                          <div className="absolute top-2 right-2 bg-emerald-500 rounded-full p-1">
                            <CheckCircle className="w-3 h-3 text-white" />
                          </div>
                        )}
                      </div>
                    ) : (
                      <label className="flex flex-col items-center justify-center gap-2 h-28 rounded-xl border border-border bg-secondary/30 hover:bg-secondary/50 cursor-pointer transition-colors">
                        <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                          <ImageIcon className="w-4 h-4 text-primary" />
                        </div>
                        <div className="text-center">
                          <p className="text-xs font-medium text-foreground">Toca para subir la captura</p>
                          <p className="text-[10px] text-muted-foreground mt-0.5">JPG o PNG, hasta 5 MB</p>
                        </div>
                        <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
                      </label>
                    )}
                  </div>
                  )}
                </motion.div>
              </AnimatePresence>
            )}

            <div className="pt-3 border-t border-border flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{servicesLabel}</span>
              <span className="font-display font-bold">
                {selectedMethod ? totalConvertedFormatted : formatMoney(total, 'USD')}
              </span>
            </div>

            {!selectedMethod ? (
              <button
                onClick={() => {
                  if (!pendingMethod) return;
                  setSelectedMethod(pendingMethod);
                  setCurrency(shouldUseVES(pendingMethod) ? 'VES' : 'USD');
                }}
                disabled={!pendingMethod}
                className={`w-full py-3 rounded-xl font-semibold text-sm transition-colors ${
                  pendingMethod
                    ? 'gradient-neon text-primary-foreground hover:opacity-90'
                    : 'bg-muted text-muted-foreground cursor-not-allowed'
                }`}
              >
                Continuar
              </button>
            ) : (
              <button
                onClick={handleConfirm}
                disabled={!canSubmit}
                className={`w-full py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-colors ${
                  canSubmit
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-muted text-muted-foreground cursor-not-allowed'
                }`}
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                {confirmLabel}
              </button>
            )}
            {selectedMethod && !hasPhone && !phoneLoading && (
              <div className="mt-2 text-xs text-amber-300 text-center">Necesitas agregar tu WhatsApp para poder confirmar el pago.</div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
    <WhatsAppRequiredModal
      open={showWhatsAppGate}
      onOpenChange={setShowWhatsAppGate}
      onSaved={(phone) => setProfilePhone(phone)}
    />
    </>
  );
};

export default CheckoutDialog;
