import React, { useEffect, useRef, useState } from 'react';
import {
  Loader2,
  CreditCard,
  Upload,
  ImageIcon,
  MessageCircle,
  Check,
  Clock,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import PaymentMethods, { PaymentMethod as PMType } from './PaymentMethods';
import PaymentDetailsCard from './PaymentDetailsCard';
import { useAuth } from '@/hooks/useAuth';
import { useCart } from '@/hooks/useCart';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { useCurrencyConverter, formatConvertedAmount, shouldUseVES } from '@/hooks/useCurrencyConverter';
import { useCurrency } from '@/context/CurrencyContext';
import { getWhatsAppUrl } from '@/lib/whatsapp';
import { formatDurationLabel } from '@/lib/durationVariants';
import { fetchProfileWhatsAppPhone } from '@/lib/profilePhone';
import useResellerPrice from '@/hooks/useResellerPrice';

const CHECKOUT_SESSION_KEY = 'vortex_checkout_session_state_v1';

interface PersistedCheckoutState {
  selectedMethod: PMType | null;
  receiptUrl: string | null;
  receiptFileName?: string | null;
  checkoutStep?: number;
  orderNumber?: string | null;
  orderStatus?: string | null;
  orderTotalFormatted?: string;
  orderReceiptName?: string | null;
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
  const { user } = useAuth();
  const { items, total, subtotal, discount, clear } = useCart();
  const { isReseller, getPrice: getResellerPrice } = useResellerPrice();
  const { currency, setCurrency, refreshRate } = useCurrency();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState(1);
  const [selectedMethod, setSelectedMethod] = useState<PMType | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptFileName, setReceiptFileName] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [paymentWhatsApp, setPaymentWhatsApp] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [orderNumber, setOrderNumber] = useState<string | null>(null);
  const [orderStatus, setOrderStatus] = useState<string | null>(null);
  const [orderTotalFormatted, setOrderTotalFormatted] = useState<string>('');
  const [orderReceiptName, setOrderReceiptName] = useState<string | null>(null);
  const [profilePhone, setProfilePhone] = useState<string | null>(null);
  const [phoneLoading, setPhoneLoading] = useState(false);
  const isSubmittingRef = useRef(false);

  const { amount: totalConvertedAmount, formatted: totalConvertedFormatted, isVES, exchangeRate: safeExchangeRate } =
    useCurrencyConverter(total, selectedMethod);
  const subtotalDisplay = formatConvertedAmount(subtotal, selectedMethod, safeExchangeRate);
  const discountDisplay = formatConvertedAmount(discount, selectedMethod, safeExchangeRate);

  useEffect(() => {
    if (!open) return;

    const restoreState = () => {
      const persisted = loadPersistedCheckoutState();
      if (persisted) {
        setSelectedMethod(persisted.selectedMethod);
        setReceiptUrl(persisted.receiptUrl);
        setReceiptPreview(persisted.receiptUrl);
        setReceiptFileName(persisted.receiptFileName ?? null);
        setOrderNumber(persisted.orderNumber ?? null);
        setOrderStatus(persisted.orderStatus ?? null);
        setOrderTotalFormatted(persisted.orderTotalFormatted ?? '');
        setOrderReceiptName(persisted.orderReceiptName ?? null);
        setCurrency(persisted.currency);
        setCheckoutStep(persisted.checkoutStep ?? 1);
      } else {
        setCurrency('USD');
        setCheckoutStep(1);
      }
    };

    restoreState();
    refreshRate().catch((error) => {
      console.warn('[Checkout] Error refrescando la tasa de cambio:', error);
    });
  }, [open, refreshRate, setCurrency]);

  useEffect(() => {
    if (!open) return;
    savePersistedCheckoutState({
      selectedMethod,
      receiptUrl,
      receiptFileName,
      checkoutStep,
      orderNumber,
      orderStatus,
      orderTotalFormatted,
      orderReceiptName,
      currency,
    });
  }, [open, selectedMethod, receiptUrl, receiptFileName, checkoutStep, orderNumber, orderStatus, orderTotalFormatted, orderReceiptName, currency]);

  useEffect(() => {
    if (!open) {
      clearPersistedCheckoutState();
      isSubmittingRef.current = false;
    }
  }, [open]);

  useEffect(() => {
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

  const handleFileChange = async (file: File | null) => {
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
    setReceiptFileName(file.name);
    setReceiptPreview(URL.createObjectURL(file));

    if (!user) return;
    setUploading(true);
    const ext = file.name.split('.').pop();
    const path = `${user.id}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from('receipts').upload(path, file);
    if (error) {
      toast.error('Error subiendo comprobante');
      setReceiptFile(null);
      setReceiptFileName(null);
      setReceiptPreview(null);
      setUploading(false);
      return;
    }

    // El bucket `receipts` es privado: se usa una URL firmada temporal en lugar de una URL pública.
    const { data: urlData, error: signError } = await supabase.storage
      .from('receipts')
      .createSignedUrl(path, 60 * 60 * 24 * 7);

    if (signError || !urlData?.signedUrl) {
      toast.error('Error generando el enlace del comprobante');
      setUploading(false);
      return;
    }

    setReceiptUrl(urlData.signedUrl);
    setUploading(false);
    toast.success('Comprobante cargado');
  };

  const handleUploadInput = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    await handleFileChange(file);
  };

  const handleDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!event.dataTransfer.files.length) return;
    const file = event.dataTransfer.files[0];
    await handleFileChange(file);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
  };

  const handleConfirm = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    if (!user || !user.id) {
      toast.error('Debes iniciar sesión para confirmar tu compra');
      navigate('/auth', { state: { from: '/checkout' } });
      isSubmittingRef.current = false;
      return;
    }

    if (!items || items.length === 0) {
      toast.error('Tu carrito está vacío');
      isSubmittingRef.current = false;
      return;
    }

    if (!selectedMethod) {
      toast.error('Selecciona un método de pago');
      isSubmittingRef.current = false;
      return;
    }

    if (!receiptUrl) {
      toast.error('Debes subir el comprobante de pago antes de confirmar.');
      isSubmittingRef.current = false;
      return;
    }

    if (!acceptedTerms) {
      toast.error('Debes aceptar que la entrega ocurre después de la verificación.');
      isSubmittingRef.current = false;
      return;
    }

    setSubmitting(true);

    try {
      const formatDurationForOrder = (days?: number) => formatDurationLabel(days ?? 30);
      const orderTotal = isReseller
        ? items.reduce((sum, item) => sum + getResellerPrice(item.product.id, item.product.price) * item.quantity, 0)
        : total;
      const productNames = items
        .map((item) =>
          item.product.renewal
            ? `${item.product.name} (Renovación: ${item.product.unique_service_id || item.product.subscription_id}) x${item.quantity}`
            : `${item.product.name}${item.product.duration_days ? ` (${formatDurationForOrder(item.product.duration_days)})` : ''} x${item.quantity}`
        )
        .join(', ');

      const orderPayload: {
        user_id: string;
        customer_email: string;
        product_name: string;
        total: number;
        status: string;
        notes: string;
      } = {
        user_id: user.id,
        customer_email: user.email || '',
        product_name: productNames,
        total: orderTotal,
        status: 'pending_approval',
        notes: JSON.stringify({
          payment_method: selectedMethod.method_name,
          payment_channel: selectedMethod.method_type,
          reference: paymentReference,
          whatsapp: paymentWhatsApp,
          receipt_name: receiptFileName,
          exchange_rate: safeExchangeRate,
          is_ves: isVES,
        }),
      };

      const { data: orderData, error: orderErr } = await supabase
        .from('orders')
        .insert(orderPayload)
        .select('id')
        .maybeSingle();

      if (orderErr || !orderData) {
        throw new Error(`Order error: ${orderErr?.message || 'No se pudo crear el pedido'}`);
      }

      const createdOrderId = String(orderData.id);
      const displayOrderNumber = `VORTEX-${createdOrderId.slice(0, 8).toUpperCase()}`;
      setOrderNumber(displayOrderNumber);
      setOrderStatus('Esperando Aprobación');
      setOrderTotalFormatted(isVES ? totalConvertedFormatted : `$${orderTotal.toFixed(2)}`);
      setOrderReceiptName(receiptFileName);

      const { error: phErr } = await supabase.from('payment_history').insert({
        user_id: user.id,
        subscription_id: null,
        amount: isVES ? parseFloat(totalConvertedAmount.toFixed(2)) : orderTotal,
        receipt_url: receiptUrl,
        method: selectedMethod.method_name,
        status: 'pending_approval',
        notes: `Order ${displayOrderNumber}`,
      });

      if (phErr) {
        console.warn('[Checkout] payment_history warning:', phErr.message);
      }

      clear();
      setCheckoutStep(3);
      toast.success('Pedido registrado. Ahora puedes avisar por WhatsApp.');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error desconocido';
      console.error('[Checkout] Error:', err);
      toast.error(`❌ ${message}`);
    } finally {
      setSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  const selected = selectedMethod;
  const hasPhone = Boolean(profilePhone);
  const canProceed = Boolean(selectedMethod && !submitting && !uploading);
  const canSubmitReceipt = Boolean(selectedMethod && receiptUrl && acceptedTerms && !submitting && !uploading);
  const stepItems = [
    { label: 'Método de pago', index: 1 },
    { label: 'Comprobante', index: 2 },
    { label: 'Confirmación', index: 3 },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        suppressHydrationWarning
        className="border border-white/10 bg-[#05070c]/95 p-0 shadow-[0_0_0_1px_rgba(255,255,255,0.03)] sm:rounded-[24px] max-w-[760px] w-[calc(100%-1rem)]"
      >
        {!user ? (
          <div className="py-8 px-6 flex flex-col items-center gap-4 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-[18px] border border-primary/20 bg-primary/10 text-primary">
              <svg
                className="w-8 h-8"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden
              >
                <path d="M12 15a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" fill="currentColor" />
                <path
                  d="M7 10V8a5 5 0 1110 0v2h1a1 1 0 011 1v8a1 1 0 01-1 1H6a1 1 0 01-1-1v-8a1 1 0 011-1h1zm2 0h6V8a3 3 0 10-6 0v2z"
                  fill="currentColor"
                />
              </svg>
            </div>
            <h2 className="font-display text-lg text-white">Inicia sesión para continuar</h2>
            <p className="text-sm text-white/55">Necesitas una cuenta para completar tu compra.</p>

            <div className="w-full flex gap-3 mt-2">
              <button
                onClick={() => {
                  onOpenChange(false);
                  navigate('/auth', { state: { from: '/cart' } });
                }}
                className="flex-1 py-3 rounded-[14px] font-semibold text-sm gradient-neon text-primary-foreground transition-all duration-150"
              >
                Iniciar sesión
              </button>
              <button
                onClick={() => {
                  onOpenChange(false);
                  navigate('/auth', { state: { from: '/cart', register: true } });
                }}
                className="flex-1 py-3 rounded-[14px] font-semibold text-sm border border-white/10 bg-white/5 text-white/70 hover:bg-white/10 transition-colors duration-150"
              >
                Crear cuenta
              </button>
            </div>
          </div>
        ) : (
          <div className="px-5 pb-5">
            <DialogHeader className="pt-5">
              <DialogTitle className="font-display text-lg flex items-center gap-2 text-white">
                <CreditCard className="w-5 h-5 text-primary" />
                Confirmar Pago
              </DialogTitle>
              <DialogDescription className="text-xs text-white/45">
                {checkoutStep === 1 && 'Selecciona tu método de pago'}
                {checkoutStep === 2 && 'Sube tu comprobante y completa los detalles'}
                {checkoutStep === 3 && 'Tu orden está en revisión'}
              </DialogDescription>
            </DialogHeader>

            <div className="mt-5 rounded-[18px] border border-white/10 bg-white/5 p-4">
              <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.28em] text-white/55 mb-3">
                <span>PASO {checkoutStep} DE 3</span>
                <span>{stepItems[checkoutStep - 1].label}</span>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {stepItems.map((step) => {
                  const completed = step.index < checkoutStep;
                  const active = step.index === checkoutStep;
                  return (
                    <div key={step.index} className="flex flex-col items-center gap-2">
                      <div
                        className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold transition ${
                          completed
                            ? 'bg-gradient-to-br from-cyan-400 to-blue-500 text-black'
                            : active
                            ? 'bg-white text-black'
                            : 'bg-white/5 text-white/55'
                        }`}
                      >
                        {completed ? <Check className="w-4 h-4" /> : step.index}
                      </div>
                      <span className="text-[10px] text-center text-white/55">{step.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {checkoutStep === 1 && (
              <div className="space-y-5 mt-5">
                <PaymentMethods
                  selectedId={selectedMethod?.id ?? null}
                  onSelect={(method) => {
                    setSelectedMethod(method);
                    setCurrency(shouldUseVES(method) ? 'VES' : 'USD');
                  }}
                />

                {selectedMethod && (
                  <div className="rounded-[20px] border border-white/10 bg-[#0b1220]/80 p-4">
                    <PaymentDetailsCard
                      methodName={selectedMethod.method_name}
                      methodType={selectedMethod.method_type}
                      accountInfo={selectedMethod.account_info}
                      instructions={selectedMethod.instructions}
                    />
                    <button
                      type="button"
                      onClick={() => setCheckoutStep(2)}
                      className="mt-4 w-full rounded-[16px] bg-[#0c1830] px-4 py-3 text-sm font-semibold text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                    >
                      Continuar al comprobante
                    </button>
                  </div>
                )}
              </div>
            )}

            {checkoutStep === 2 && (
              <div className="space-y-5 mt-5">
                <div className="rounded-[20px] border border-white/10 bg-[#0b1220]/80 p-4">
                  {selectedMethod && (
                    <PaymentDetailsCard
                      methodName={selectedMethod.method_name}
                      methodType={selectedMethod.method_type}
                      accountInfo={selectedMethod.account_info}
                      instructions={selectedMethod.instructions}
                    />
                  )}
                </div>

                <div
                  onDrop={handleDrop}
                  onDragOver={handleDragOver}
                  className={`rounded-[20px] border ${
                    receiptUrl ? 'border-emerald-400/40 bg-emerald-500/10' : 'border-dashed border-white/20 bg-white/5'
                  } p-8 text-center transition-colors duration-200`}
                >
                  {receiptUrl ? (
                    <div className="space-y-3">
                      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400">
                        <Check className="w-6 h-6" />
                      </div>
                      <p className="text-sm font-semibold text-white">Comprobante cargado</p>
                      <p className="text-[12px] text-white/55">{receiptFileName ?? 'Archivo subido correctamente'}</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-white/5 text-primary">
                        <Upload className="w-5 h-5" />
                      </div>
                      <p className="text-sm text-white">Arrastra la captura o toca para elegirla</p>
                      <p className="text-[11px] text-white/45">JPG o PNG, hasta 5 MB</p>
                      <label className="inline-flex cursor-pointer rounded-[12px] border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
                        Elegir archivo
                        <input type="file" accept="image/*" className="sr-only" onChange={handleUploadInput} />
                      </label>
                    </div>
                  )}
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <label className="block text-sm text-white/70">
                    WhatsApp
                    <input
                      type="tel"
                      value={paymentWhatsApp}
                      onChange={(event) => setPaymentWhatsApp(event.target.value)}
                      placeholder="+584121234567"
                      className="mt-2 w-full rounded-xl border border-white/10 bg-[#03040a] px-4 py-3 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                    />
                    <span className="text-[11px] text-white/45 mt-1 block">Formato internacional. Ejemplo: +584121234567</span>
                  </label>
                  <label className="block text-sm text-white/70">
                    Referencia del pago
                    <input
                      type="text"
                      value={paymentReference}
                      onChange={(event) => setPaymentReference(event.target.value)}
                      placeholder="Últimos 6 dígitos"
                      className="mt-2 w-full rounded-xl border border-white/10 bg-[#03040a] px-4 py-3 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                    />
                  </label>
                </div>

                <label className="inline-flex items-start gap-3 text-sm text-white/70">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(event) => setAcceptedTerms(event.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-white/10 bg-[#03040a] text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  />
                  <span>Entiendo que la entrega ocurre después de que el equipo verifica el pago.</span>
                </label>

                <div className="rounded-[20px] border border-white/10 bg-white/5 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-white/60">Subtotal</span>
                    <span className="text-sm text-white/90">{subtotalDisplay}</span>
                  </div>
                  {discount > 0 && (
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-sm text-emerald-300">Descuento</span>
                      <span className="text-sm text-emerald-300">-{discountDisplay}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between mt-3 border-t border-white/10 pt-3">
                    <span className="text-sm text-white/60">Total</span>
                    <span className="font-display text-lg font-semibold text-[#d8b227]">{isVES ? totalConvertedFormatted : `$${total.toFixed(2)}`}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setCheckoutStep(1)}
                    className="flex-1 rounded-[16px] border border-white/10 bg-white/5 px-4 py-3 text-sm font-semibold text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirm}
                    disabled={!canSubmitReceipt}
                    className={`flex-1 rounded-[16px] px-4 py-3 text-sm font-semibold transition-all duration-150 ${
                      canSubmitReceipt
                        ? 'gradient-neon text-primary-foreground hover:opacity-90'
                        : 'bg-white/10 text-white/45 cursor-not-allowed'
                    }`}
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : <span className="inline-flex items-center justify-center gap-2"><MessageCircle className="w-4 h-4" />Confirmar comprobante</span>}
                  </button>
                </div>
                {!hasPhone && !phoneLoading && (
                  <div className="mt-2 text-xs text-amber-300 text-center">
                    El contacto del perfil no está disponible en este momento, pero puedes continuar con el pago.
                  </div>
                )}
              </div>
            )}

            {checkoutStep === 3 && (
              <div className="space-y-5 mt-5">
                <div className="rounded-[20px] border border-emerald-400/20 bg-emerald-500/10 p-5">
                  <div className="flex items-center gap-3">
                    <div className="rounded-[14px] bg-emerald-500/15 p-3">
                      <Clock className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">Orden pendiente de aprobación</p>
                      <p className="text-sm text-white/70">Recibimos tu comprobante y verificamos el pago. Normalmente respondemos en 20–30 minutos.</p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-[18px] border border-white/10 bg-white/5 p-4">
                    <p className="text-[11px] uppercase tracking-[0.28em] text-white/50 mb-2">Nº de pedido</p>
                    <p className="font-mono text-sm text-white">{orderNumber || 'VORTEX-00000000'}</p>
                  </div>
                  <div className="rounded-[18px] border border-white/10 bg-white/5 p-4">
                    <p className="text-[11px] uppercase tracking-[0.28em] text-white/50 mb-2">Método</p>
                    <p className="text-sm text-white">{selectedMethod?.method_name || 'Pendiente'}</p>
                  </div>
                  <div className="rounded-[18px] border border-white/10 bg-white/5 p-4">
                    <p className="text-[11px] uppercase tracking-[0.28em] text-white/50 mb-2">Total</p>
                    <p className="font-display text-lg font-semibold text-[#d8b227]">{orderTotalFormatted || (isVES ? totalConvertedFormatted : `$${total.toFixed(2)}`)}</p>
                  </div>
                  <div className="rounded-[18px] border border-white/10 bg-white/5 p-4">
                    <p className="text-[11px] uppercase tracking-[0.28em] text-white/50 mb-2">Comprobante</p>
                    <p className="text-sm text-white truncate">{orderReceiptName || 'Archivo subido'}</p>
                  </div>
                </div>

                <div className="rounded-[20px] border border-white/10 bg-white/5 p-4">
                  <div className="space-y-3">
                    <div className="flex items-start gap-3 text-sm text-white/75">
                      <span className="font-mono text-[#60a5fa]">01</span>
                      <span>Revisamos tu comprobante y validamos el pago.</span>
                    </div>
                    <div className="flex items-start gap-3 text-sm text-white/75">
                      <span className="font-mono text-[#60a5fa]">02</span>
                      <span>Asignamos el servicio a tu panel y publicamos tus credenciales.</span>
                    </div>
                    <div className="flex items-start gap-3 text-sm text-white/75">
                      <span className="font-mono text-[#60a5fa]">03</span>
                      <span>Te avisamos por WhatsApp cuando esté listo.</span>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      const message = `Hola, mi pedido ${orderNumber || ''} está en revisión. Confirmo que ya pagué por ${selectedMethod?.method_name || 'el método seleccionado'}.`;
                      window.open(getWhatsAppUrl(message), '_blank');
                    }}
                    className="rounded-[16px] gradient-neon px-4 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-all duration-150"
                  >
                    Avisar por WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      navigate('/dashboard');
                    }}
                    className="rounded-[16px] border border-white/10 bg-white/5 px-4 py-3 text-sm font-semibold text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  >
                    Ir a mi panel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CheckoutDialog;
