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
import { useServices } from '@/hooks/useServices';
import { useAuth } from '@/hooks/useAuth';
import { CartServiceTerms } from '@/components/shop/CartServiceTerms';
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
import { useAppliedPromo } from './usePromoCode';
import { useReceiptUpload } from './useReceiptUpload';
import { submitCheckoutOrder, CheckoutSubmissionError } from './submitOrder';
import { hasPendingBinanceCheckout } from '@/lib/shop/binanceTransferCheckout';
import { BinanceMerchantCheckout } from './BinanceMerchantCheckout';
import { BusinessHoursNotice } from '@/components/shop/BusinessHoursNotice';
import { releaseOneStockUnit } from '@/lib/shop/stockReservations';
import { openWhatsApp } from '@/lib/whatsappChooser';

interface CheckoutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 'dialog' (por defecto): ventana flotante, como en /cart.
   * 'inline': el mismo checkout dentro del carrito lateral (CartDrawer),
   * sin ventana; el panel se encarga de la cabecera y de volver atrás. */
  variant?: 'dialog' | 'inline';
}

const CheckoutDialog = ({ open, onOpenChange, variant = 'dialog' }: CheckoutDialogProps) => {
  const { user, isAdmin } = useAuth();
  const { services } = useServices();
  const { items, count, streamingCount, total, discount, discountBreakdown, discountSettings, clear, removeItem, setQuantity, refreshPrices, ownerCreditPercentage, ownerCreditDecision, applyOwnerCredit } = useCart();
  const { isReseller, loading: resellerPriceLoading, getPrice: getResellerPrice } = useResellerPrice();
  const { loading: resellerGamingPriceLoading, getPrice: getResellerGamingPrice } = useResellerGamingPrice();
  const { currency, setCurrency, refreshRate, convertToVES, formatMoney } = useCurrency();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [merchantPaymentOpen, setMerchantPaymentOpen] = useState(false);
  const [binanceManual, setBinanceManual] = useState(false);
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
  // El código promocional se aplica en el carrito (PromoCodeBox); acá solo
  // se lee para registrarlo con el pedido (submitOrder.ts).
  const appliedPromo = useAppliedPromo();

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
  const showBinanceVerification = isBinancePay && !binanceManual;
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
      setBinanceManual(false);
      setMerchantPaymentOpen(false);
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
    // CartPage.tsx y CartDrawer.tsx envuelven este diálogo en un componente
    // con key={checkoutOpen ? 'checkout-open' : 'checkout-closed'}: cada vez
    // que se abre o se cierra se monta una instancia nueva, y este cleanup
    // corre en cada desmonte real. Limpia el método de pago guardado en
    // sessionStorage para que no reaparezca solo al volver a abrir. El
    // código promocional ya NO se borra acá: se aplica en el carrito
    // (PromoCodeBox) y sigue a la vista ahí, con su botón "Quitar" — ver
    // useAppliedPromo en usePromoCode.ts. Un F5 real no dispara este
    // cleanup, así que refrescar a mitad de un checkout sigue funcionando.
    return () => {
      clearPersistedCheckoutState();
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

    if (merchantPaymentOpen || hasPendingBinanceCheckout(user.id)) {
      isSubmittingRef.current = false;
      toast.error('Verifica el pago de Binance que ya está en proceso.');
      return;
    }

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
    setBinanceManual(false);
    setMerchantPaymentOpen(false);
    setPendingMethod(selectedMethod);
    setSelectedMethod(null);
    resetReceipt();
    setCurrency('USD');
  };

  const STEPS = [
    { key: 'metodo', label: 'Método' },
    { key: 'comprobante', label: showBinanceVerification ? 'Verificación' : 'Comprobante' },
    { key: 'confirmacion', label: 'Confirmación' },
  ];
  const activeStepIndex = selectedMethod ? 1 : 0;
  const inline = variant === 'inline';

  const goToAuth = (register = false) => {
    onOpenChange(false);
    navigate('/auth', { state: register ? { from: '/cart', register: true } : { from: '/cart' } });
  };

  const loginView = (
    <div className="py-8 px-6 flex flex-col items-center gap-4 text-center">
      <svg className="w-12 h-12 text-primary" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
        <path d="M12 15a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" fill="currentColor" />
        <path d="M7 10V8a5 5 0 1110 0v2h1a1 1 0 011 1v8a1 1 0 01-1 1H6a1 1 0 01-1-1v-8a1 1 0 011-1h1zm2 0h6V8a3 3 0 10-6 0v2z" fill="currentColor" />
      </svg>
      <h2 className="font-display text-lg">Inicia sesión para continuar</h2>
      <p className="text-sm text-muted-foreground">Necesitas una cuenta para completar tu compra.</p>

      <div className="w-full flex gap-3 mt-2">
        <button
          onClick={() => goToAuth()}
          className="flex-1 py-3 rounded-xl font-semibold text-sm bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
        >
          Iniciar sesión
        </button>
        <button
          onClick={() => goToAuth(true)}
          className="flex-1 py-3 rounded-xl font-semibold text-sm border border-border text-foreground bg-transparent hover:bg-secondary/5 transition-colors"
        >
          Crear cuenta
        </button>
      </div>
    </div>
  );

  const stepsBar = (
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
  );

  const receiptUpload = (
    <div>
      <p className={`font-medium mb-2 ${inline ? 'text-[11px] uppercase tracking-[0.12em] text-[#98a1b3]' : 'text-xs'}`}>Comprobante</p>
      {receiptPreview ? (
        <div className="relative">
          <img src={receiptPreview} alt="Comprobante" className={`w-full object-cover rounded-xl ${inline ? 'h-32' : 'h-28'}`} />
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
          {inline && !uploading && (
            // En el carrito lateral se puede cambiar la imagen sin volver a
            // elegir el método de pago.
            <label className="absolute bottom-2 right-2 cursor-pointer rounded-lg border border-white/15 bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur hover:bg-black/75">
              Cambiar
              <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
            </label>
          )}
        </div>
      ) : (
        <label
          className={`flex flex-col items-center justify-center gap-2 rounded-xl border cursor-pointer transition-colors ${
            inline
              ? 'h-24 border-dashed border-[#283042] bg-white/[0.02] hover:border-[#1a8cff]/60 hover:bg-white/[0.04]'
              : 'h-28 border-border bg-secondary/30 hover:bg-secondary/50'
          }`}
        >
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
  );

  const amountCard = (
            <div className={`rounded-xl border ${inline ? 'border-[#1a8cff]/30 bg-[#1a8cff]/[0.06] p-3' : 'border-border bg-secondary/30 p-4'}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-widest mb-1">
                    Monto exacto a transferir
                  </p>
                  <p className={`font-display font-bold gold-text truncate ${inline ? 'text-xl' : 'text-2xl'}`}>{totalConvertedFormatted}</p>
                  {isVES && (
                    <p className="text-xs text-muted-foreground mt-1">Equivalente a ${total.toFixed(2)}</p>
                  )}
                </div>
                <button
                  onClick={handleCopyAmount}
                  aria-label="Copiar monto"
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-secondary/70 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {inline ? 'Copiar' : 'Copiar monto'}
                </button>
              </div>
            </div>
  );

  const detailsCard = selected ? (
              <PaymentDetailsCard
                methodName={selected.method_name}
                methodType={selected.method_type}
                accountInfo={selected.account_info}
                instructions={selected.instructions}
                onChangeMethod={handleChangeMethod}
                compact={inline}
              />
  ) : null;

  const binanceEligible = hasPhone && !appliedPromo && discountBreakdown.length === 0
    && items.length > 0 && items.every(({ product }) =>
      product.product_type !== 'gaming_topup' && !product.email && !product.password
      && services.some((service) => service.id === product.id && service.automatic_delivery
        && !service.manual_out_of_stock && !service.requires_email && !service.requires_password));

  const binanceVerification = user ? (
    <section aria-label="Verificación automática de Binance Pay" className="space-y-3">
      <div>
        <h3 className="font-display font-semibold">Verificación automática</h3>
        <p className="text-sm text-muted-foreground">Paga con Binance Pay y verifica el estado de tu orden aquí.</p>
      </div>
      {phoneLoading ? (
        <p role="status" className="text-sm text-muted-foreground">Cargando tus datos…</p>
      ) : !hasPhone ? (
        <button type="button" className="admin-btn" onClick={() => setShowWhatsAppGate(true)}>Agregar WhatsApp</button>
      ) : !binanceEligible && !merchantPaymentOpen ? (
        <p className="text-sm text-muted-foreground">La verificación automática no está disponible para este carrito.</p>
      ) : null}
      <BinanceMerchantCheckout key={user.id} userId={user.id} items={items} total={total}
        eligible={binanceEligible}
        onLockChange={setMerchantPaymentOpen}
        onDelivered={(sameCart) => {
          if (sameCart) clear();
          onOpenChange(false);
          toast.success(sameCart && items.length > 0 && items.every(({ product }) => product.renewal)
            ? 'Tu renovación se completó'
            : 'Tus accesos están listos');
          navigate(isReseller ? '/reseller' : '/dashboard');
        }} />

      <div className="flex flex-wrap gap-3 text-sm">
        <button type="button" className="text-primary underline underline-offset-4" onClick={handleChangeMethod}>
          Cambiar método
        </button>
        {!merchantPaymentOpen && (
          <button type="button" className="text-muted-foreground underline underline-offset-4"
            onClick={() => setBinanceManual(true)}>Pagar con comprobante</button>
        )}
      </div>
    </section>
  ) : null;

  const content = (
    <>
      <BusinessHoursNotice />

      {stepsBar}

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

      {showBinanceVerification ? binanceVerification : !selectedMethod ? (
        <div className="space-y-4">
          {inline && (
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#98a1b3]">Elige cómo vas a pagar</p>
          )}
          <PaymentMethods
            selectedId={pendingMethod?.id ?? null}
            onSelect={(method) => {
              setPendingMethod(method);
              if (isBinancePayMethod(method)) {
                setBinanceManual(false);
                setSelectedMethod(method);
                setCurrency('USD');
              }
            }}
            compact={inline}
          />

          {!inline && (
            <div className="rounded-xl border border-border bg-secondary/30 p-4">
              <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-widest mb-1">
                Total a pagar
              </p>
              <p className="font-display font-bold text-2xl gold-text">{formatMoney(total, 'USD')}</p>
              <p className="text-xs text-muted-foreground mt-1">{totalVesAlways} a la tasa de hoy</p>
            </div>
          )}
        </div>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={selectedMethod.id}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className={inline ? 'space-y-3' : 'space-y-4'}
          >
            {/* Carrito lateral: primero el monto exacto (lo que el cliente
                copia) y después los datos y las instrucciones. En la ventana
                de /cart se mantiene el orden de siempre. */}
            {inline ? <>{amountCard}{detailsCard}</> : <>{detailsCard}{amountCard}</>}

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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-amber-200">Pagar con comprobante</p>
                  <button type="button" className="text-xs text-primary underline underline-offset-4"
                    onClick={() => setBinanceManual(false)}>Volver a verificación automática</button>
                </div>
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

            {receiptUpload}
          </motion.div>
        </AnimatePresence>
      )}

      <CartServiceTerms items={items} />
    </>
  );

  const actions = (
    <>
      <div className={`flex items-center justify-between text-sm ${inline ? 'mb-2.5' : 'pt-3 border-t border-border'}`}>
        <span className="text-muted-foreground">{servicesLabel}</span>
        <span className={`font-display font-bold ${inline ? 'text-lg gold-text' : ''}`}>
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
          className={`w-full rounded-xl font-semibold text-sm transition-colors ${inline ? 'h-11' : 'py-3'} ${
            pendingMethod
              ? 'gradient-neon text-primary-foreground hover:opacity-90'
              : 'bg-muted text-muted-foreground cursor-not-allowed'
          }`}
        >
          Continuar
        </button>
      ) : showBinanceVerification ? null : (
        <button
          onClick={handleConfirm}
          disabled={!canSubmit || merchantPaymentOpen}
          className={`w-full rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-colors ${inline ? 'h-11' : 'py-3'} ${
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
      {selectedMethod && !showBinanceVerification && !hasPhone && !phoneLoading && (
        <div className="mt-2 text-xs text-amber-300 text-center">Necesitas agregar tu WhatsApp para poder confirmar el pago.</div>
      )}
    </>
  );

  const whatsappGate = (
    <WhatsAppRequiredModal
      open={showWhatsAppGate}
      onOpenChange={setShowWhatsAppGate}
      onSaved={(phone) => setProfilePhone(phone)}
    />
  );

  // Carrito lateral: el pago se muestra dentro del panel (contenido con
  // scroll y el botón fijo abajo), sin ventana flotante.
  if (inline) {
    return (
      <>
        <div className="flex-1 space-y-3 overflow-y-auto p-3">
          {user ? content : loginView}
        </div>
        {user && (
          <div className="border-t border-[#1c2230] px-4 pb-[calc(12px+env(safe-area-inset-bottom,0px))] pt-3">
            {actions}
          </div>
        )}
        {whatsappGate}
      </>
    );
  }

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        suppressHydrationWarning
        className="glass border-border sm:rounded-2xl max-w-xl w-[calc(100%-2rem)] max-h-[85vh] overflow-y-auto"
        style={{ background: '#0d0d1a', color: '#fff' }}
      >
        {/* If user is not logged in, show locked view and hide payment details */}
        {!user ? loginView : (
          <>
            <DialogHeader>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
                  <CreditCard className="w-5 h-5 text-primary" />
                </div>
                <div className="min-w-0">
                  <DialogTitle className="font-display text-lg leading-tight">Confirmar pago</DialogTitle>
                  <DialogDescription className="text-xs">
                    {showBinanceVerification ? 'Binance Pay' : selectedMethod ? 'Paga por fuera y sube el comprobante' : 'Elige tu método de pago'}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
            {content}
            {actions}
          </>
        )}
      </DialogContent>
    </Dialog>
    {whatsappGate}
    </>
  );
};

export default CheckoutDialog;
