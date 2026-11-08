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
import { fetchProfileWhatsAppPhone } from '@/lib/profilePhone';
import { acquireCheckoutLock, releaseCheckoutLock } from '@/lib/cartPersistence';
import { WhatsAppRequiredModal } from '../WhatsAppRequiredModal';
import PaymentMethods, { PaymentMethod as PMType } from '../PaymentMethods';
import PaymentDetailsCard from '../PaymentDetailsCard';
import { canSubmitCheckout, getCheckoutActionLabel } from './checkoutFlow';
import { useAuth } from '@/hooks/useAuth';
import { useCart } from '@/hooks/useCart';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { useCurrencyConverter, shouldUseVES } from '@/hooks/useCurrencyConverter';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerPrice from '@/hooks/useResellerPrice';
import useResellerGamingPrice from '@/hooks/useResellerGamingPrice';
import { BINANCE_PAY_APP_URL, isMobileOS, isBinancePayMethod, isPayPalMethod } from './constants';
import { PAYPAL_FEE_PERCENTAGE, PAYPAL_FEE_FIXED_USD, getPayPalFeeAmount } from '@/lib/paymentFees';
import {
  loadPersistedCheckoutState,
  savePersistedCheckoutState,
  clearPersistedCheckoutState,
} from './persistedState';
import { usePromoCode } from './usePromoCode';
import { useReceiptUpload } from './useReceiptUpload';
import { submitCheckoutOrder, CheckoutSubmissionError } from './submitOrder';
import { BusinessHoursNotice } from '@/components/shop/BusinessHoursNotice';
import { releaseOneStockUnit } from '@/lib/shop/stockReservations';
import { openWhatsApp } from '@/lib/whatsappChooser';

interface CheckoutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CheckoutDialog = ({ open, onOpenChange }: CheckoutDialogProps) => {
  const { user, isAdmin } = useAuth();
  const { items, count, streamingCount, promoEligibleCount, total, discount, discountBreakdown, hasBundlePromo, discountSettings, effectiveDiscountPercentage: cartEffectiveDiscountPercentage, clear, removeItem, setQuantity, refreshPrices, setPromoOverride, ownerCreditPercentage, ownerCreditDecision, applyOwnerCredit, deferOwnerCredit } = useCart();
  const { isReseller, loading: resellerPriceLoading, getPrice: getResellerPrice } = useResellerPrice();
  const { loading: resellerGamingPriceLoading, getPrice: getResellerGamingPrice } = useResellerGamingPrice();
  const { currency, setCurrency, refreshRate, convertToVES, formatMoney } = useCurrency();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<PMType | null>(null);
  const [pendingMethod, setPendingMethod] = useState<PMType | null>(null);
  const {
    receiptPreview,
    uploading,
    receiptUrl,
    handleFileChange: handleReceiptFileChange,
    restoreReceipt,
    resetReceipt,
  } = useReceiptUpload();
  const [profilePhone, setProfilePhone] = useState<string | null>(null);
  const [phoneLoading, setPhoneLoading] = useState(false);
  const [showWhatsAppGate, setShowWhatsAppGate] = useState(false);
  const {
    promoCodeInput,
    setPromoCodeInput,
    promoChecking,
    appliedPromo,
    handleApplyPromo,
    handleRemovePromo,
    resetPromoState,
  } = usePromoCode({ user, promoEligibleCount, streamingCount, hasBundlePromo, setPromoOverride });

  useEffect(() => {
    // Red de seguridad: el crédito se decide en el modal del carrito
    // (OwnerCreditOfferModal en CartPage.tsx), pero si por algún motivo el
    // cliente llega al checkout sin haber decidido (p. ej. hizo clic en
    // "Proceder al pago" antes de que terminara de cargar el saldo), se
    // aplica solo — mismo comportamiento que tenía antes de este modal, para
    // no perderle silenciosamente un descuento ya ganado. NUNCA si ya aplicó
    // un código a mano (appliedPromo): sin este chequeo, un fetch lento que
    // resuelve después de que el cliente ya cargó su propio código le pisaba
    // el código elegido con el crédito, sin que nada se lo avisara.
    if (open && ownerCreditPercentage > 0 && ownerCreditDecision === 'pending' && !appliedPromo) {
      applyOwnerCredit();
    }
  }, [open, ownerCreditPercentage, ownerCreditDecision, appliedPromo, applyOwnerCredit]);

  const isBinancePay = isBinancePayMethod(selectedMethod);
  // PayPal cobra comisión por pagos internacionales de bienes y servicios:
  // se suma acá (recién con el método ya elegido) para que a la tienda le
  // siga llegando el precio completo del catálogo — ver paymentFees.ts.
  const isPayPal = isPayPalMethod(selectedMethod);
  const paypalFee = isPayPal ? getPayPalFeeAmount(total) : 0;
  const payableTotal = total + paypalFee;
  const {
    amount: totalConvertedAmount,
    formatted: totalConvertedFormatted,
    isVES,
    exchangeRate: safeExchangeRate,
  } = useCurrencyConverter(payableTotal, selectedMethod);

  useEffect(() => {
    if (!open) return;

    const restoreState = () => {
      const persisted = loadPersistedCheckoutState();
      if (persisted) {
        setSelectedMethod(persisted.selectedMethod);
        restoreReceipt(persisted.receiptUrl);
        setCurrency(persisted.currency);
      } else {
        // Sin estado persistido (recién cerrado y limpiado, o primera vez):
        // el diálogo nunca se desmonta, así que si no se resetean acá estos
        // campos quedan con el valor de la sesión anterior en memoria.
        setSelectedMethod(null);
        resetReceipt();
        setCurrency('USD');
      }
    };

    restoreState();
    refreshRate().catch((error) => {
      console.warn('[Checkout] Error refrescando la tasa de cambio:', error);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, setCurrency, refreshRate]);

  useEffect(() => {
    if (!open) return;
    // Espera a que se resuelva con certeza el rol y, si es reseller, su
    // precio configurado (useResellerPrice, una sola consulta desde que
    // useAuth ya sabe el rol) antes de revalidar precios. Si no se espera,
    // esto corre primero con el precio de cliente normal y luego otra vez
    // con el del reseller apenas termina de cargar — la función debe
    // llamarse una sola vez, ya con el dato correcto.
    if (resellerPriceLoading || resellerGamingPriceLoading) return;

    // El carrito puede tener precios de hace horas (localStorage); se
    // resincroniza con el catálogo antes de mostrar el monto a pagar para
    // que el pedido nunca se rechace por un precio desactualizado. Para un
    // reseller, se resincroniza contra SU precio (no el de cliente normal).
    refreshPrices(
      isReseller ? getResellerPrice : undefined,
      isReseller ? getResellerGamingPrice : undefined,
    ).then((changed) => {
      if (changed) {
        toast.info('Actualizamos el precio de tu carrito según el catálogo vigente.');
      }
    }).catch((error) => {
      console.warn('[Checkout] Error revalidando precios del carrito:', error);
    });
  }, [open, resellerPriceLoading, resellerGamingPriceLoading, refreshPrices, isReseller, getResellerPrice, getResellerGamingPrice]);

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
    // CartPage.tsx envuelve este diálogo en un componente con
    // key={checkoutOpen ? 'checkout-open' : 'checkout-closed'}: cada vez que
    // se abre o se cierra, React desmonta esta instancia por completo y
    // monta una nueva — nunca hay una transición open:true→false dentro de
    // la MISMA instancia. Antes había un efecto separado que intentaba
    // detectarla con un ref "¿ya montó?" y nunca llegaba a dispararse, así
    // que resetPromoState() jamás corría al cerrar sin pagar: un código
    // promocional aplicado a mano quedaba pegado en cartStore.promoOverride
    // (un singleton fuera de React, no se resetea solo con el remount) sin
    // ningún botón "Quitar" visible para sacarlo — y si el cliente volvía a
    // abrir el checkout y pagaba, el total salía con el descuento aplicado
    // pero sin auditoría (appliedPromo ya en null en la instancia nueva), lo
    // que validate_order_total podía rechazar por no coincidir con el
    // catálogo. Este cleanup sí corre en cada desmonte real (abrir o
    // cerrar), así que resetPromoState() ahora se ejecuta siempre que
    // corresponde. Sin este cleanup el método de pago también quedaba en
    // sessionStorage y reaparecía solo al volver al carrito en la misma
    // pestaña. Un F5 real no dispara este cleanup — el navegador destruye el
    // runtime de JS antes de que React llegue a ejecutarlo — así que
    // refrescar a mitad de un checkout en curso sigue funcionando igual.
    return () => {
      clearPersistedCheckoutState();
      resetPromoState();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  }, [open, user?.id]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => handleReceiptFileChange(e, user?.id);

  const handleConfirm = async () => {
    // Mutex guard: prevents double-submission even if state hasn't re-rendered yet
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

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
      const { whatsappUrl } = await submitCheckoutOrder({
        user,
        isAdmin,
        isReseller,
        items,
        total: payableTotal,
        receiptUrl,
        selectedMethod,
        profilePhone,
        appliedPromo,
        discountBreakdown,
        // Solo se manda (y solo entonces se consume/audita en submitOrder.ts)
        // cuando el crédito fue REALMENTE el descuento aplicado a esta
        // compra — no alcanza con tener saldo > 0, porque el cliente pudo
        // haberlo dejado para después (ownerCreditDecision === 'deferred') o
        // haberlo tapado con un código aplicado a mano.
        ownerPendingDiscount: discountBreakdown.some((line) => line.key === 'owner-credit') ? ownerCreditPercentage : 0,
        streamingCount,
        isVES,
        totalConvertedAmount,
        safeExchangeRate,
        paypalFeeAmount: paypalFee,
      });

      clear();
      onOpenChange(false);
      toast.success('✅ Pedido registrado. Envía tu comprobante por WhatsApp.');

      // Navegar al panel correspondiente después de la compra/renovación:
      // un reseller no tiene "suscripciones propias" en /dashboard, su panel
      // real es /reseller.
      navigate(isReseller ? '/reseller' : '/dashboard', { replace: false });

      if (typeof window !== 'undefined') {
        setTimeout(() => {
          // No se puede cerrar tocando afuera: es la vía por la que el
          // negocio se entera del pedido (ver src/lib/whatsapp.ts).
          openWhatsApp(whatsappUrl, {
            reason: 'Envía el mensaje con tu pedido y comprobante para que lo verifiquemos.',
            dismissible: false,
          });
        }, 100);
      }
    } catch (err: unknown) {
      if (err instanceof CheckoutSubmissionError) {
        // Sacar del carrito lo que ya se compró con éxito antes del error,
        // para que un reintento no vuelva a crear una segunda instancia del
        // mismo producto. A diferencia de antes, esto es por UNIDAD: si un
        // ítem con cantidad 3 falló recién en la 3ra unidad (las primeras 2
        // ya se crearon), sacarlo entero del carrito perdía el rastro de
        // esas 2 (un reintento las duplicaría) — ahora se baja la cantidad
        // a lo que realmente falta, y solo se saca del todo si se
        // compraron TODAS las unidades que tenía.
        err.succeededUnitsByKey.forEach((succeededUnits, key) => {
          const cartItem = items.find(i => (i.product.cart_key ?? i.product.id) === key);
          const originalQuantity = cartItem?.quantity ?? succeededUnits;
          if (succeededUnits >= originalQuantity) {
            // removeItem ya libera TODA la reserva de este servicio (ver
            // removeFromCart en cartStore.ts).
            removeItem(key);
          } else {
            setQuantity(key, originalQuantity - succeededUnits);
            // Las unidades que sí se compraron dejaron de ser una reserva
            // temporal (ya son pedidos reales) — sin esto, claim_stock_unit
            // seguía bloqueando esos cupos por hasta 30 min más, aunque ya
            // estuvieran vendidos, negándoselos a otros clientes. Mismo
            // criterio que el botón "-" manual del carrito (CartPage.tsx):
            // combos/gaming no pasan por este sistema de reserva.
            const isCombo = cartItem?.product.category === 'Combos';
            const isGaming = cartItem?.product.product_type === 'gaming_topup';
            if (cartItem && !isCombo && !isGaming) {
              for (let i = 0; i < succeededUnits; i++) {
                void releaseOneStockUnit(cartItem.product.name);
              }
            }
          }
        });
        toast.error(
          err.succeededUnitsByKey.size > 0
            ? `❌ ${err.message} — la parte de tu pedido que sí se procesó ya se sacó del carrito; el resto sigue ahí para reintentar.`
            : `❌ ${err.message}`,
          { duration: 7000 },
        );
      } else {
        const errorMessage = err instanceof Error ? err.message : 'Error desconocido';
        console.error('[Checkout] Error:', err);
        toast.error(`❌ ${errorMessage}`, { duration: 7000 });
      }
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
    resetReceipt();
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

            <BusinessHoursNotice />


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

            {discountBreakdown.length > 0 && (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-widest text-emerald-300/80">
                  Por qué pagas menos
                </p>
                {discountBreakdown.map((line) => (
                  <div key={line.key} className="flex items-start justify-between gap-3 text-xs text-emerald-200">
                    <span>{line.label}{line.alreadyInPrice ? ' (ya aplicado en el precio)' : ''}</span>
                    <span className="shrink-0 font-semibold">-{formatMoney(line.amount, 'USD')}</span>
                  </div>
                ))}
              </div>
            )}

            {!isReseller && (
              <div className="rounded-xl border border-border bg-secondary/30 p-3">
                {hasBundlePromo ? (
                  <p className="text-xs text-muted-foreground">
                    Tu carrito tiene una promoción de complemento activa, así que no se pueden usar códigos promocionales en esta compra.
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
                ) : ownerCreditPercentage > 0 && ownerCreditDecision !== 'deferred' ? (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-emerald-300">
                      🎁 Tienes un {cartEffectiveDiscountPercentage}% de descuento acumulado — se aplicará automáticamente en esta compra.
                    </p>
                    <button
                      type="button"
                      onClick={deferOwnerCredit}
                      className="shrink-0 text-xs text-muted-foreground underline hover:text-foreground"
                    >
                      Dejar para después
                    </button>
                  </div>
                ) : (
                  // Sin código aplicado y sin crédito "aplicado" activo: siempre se
                  // puede escribir un código a mano, aunque haya crédito DEJADO
                  // PARA DESPUÉS — antes esas dos ramas de arriba cubrían cualquier
                  // ownerCreditPercentage > 0 sin importar la decisión, así que un
                  // cliente que decía "Dejar para después" se quedaba sin forma de
                  // llegar nunca a este input.
                  <div className="space-y-2">
                    {ownerCreditPercentage > 0 && ownerCreditDecision === 'deferred' && (
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-muted-foreground">
                          Tienes un {Math.round(ownerCreditPercentage)}% de descuento acumulado sin usar en esta compra.
                        </p>
                        <button
                          type="button"
                          onClick={applyOwnerCredit}
                          className="shrink-0 text-xs text-primary underline hover:text-foreground"
                        >
                          Aplicar ahora
                        </button>
                      </div>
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

                  {/* PayPal: cobra comisión por pagos internacionales, se explica el motivo */}
                  {isPayPal && paypalFee > 0 && (
                    <div className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-amber-200">Comisión PayPal ({PAYPAL_FEE_PERCENTAGE}% + ${PAYPAL_FEE_FIXED_USD.toFixed(2)})</span>
                        <span className="font-semibold text-amber-200">+{formatMoney(paypalFee, 'USD')}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        PayPal cobra esta comisión por procesar pagos internacionales de bienes y servicios.
                        La sumamos al total del catálogo (${total.toFixed(2)}) para que el pedido llegue completo
                        después de que PayPal descuente su parte.
                      </p>
                    </div>
                  )}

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
