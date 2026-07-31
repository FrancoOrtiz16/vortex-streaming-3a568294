import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, ArrowLeft, CreditCard, Upload, ImageIcon, CheckCircle2 as CheckCircle, MessageCircle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { createNewSubscriptionInstance, renewExistingSubscription } from '@/lib/subscriptionManager';
import { fetchProfileWhatsAppPhone } from '@/lib/profilePhone';
import PaymentMethods, { PaymentMethod as PMType } from './PaymentMethods';
import PaymentDetailsCard from './PaymentDetailsCard';
import { canSubmitCheckout, getCheckoutActionLabel } from './checkoutFlow';
import { useAuth } from '@/hooks/useAuth';
import { useCart } from '@/hooks/useCart';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { useCurrencyConverter, formatConvertedAmount, shouldUseVES } from '@/hooks/useCurrencyConverter';
import { useCurrency } from '@/context/CurrencyContext';
import { getWhatsAppUrl } from '@/lib/whatsapp';
import { formatDurationLabel } from '@/lib/durationVariants';
import useResellerPrice from '@/hooks/useResellerPrice';

const CHECKOUT_SESSION_KEY = 'vortex_checkout_session_state_v1';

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
  const { user } = useAuth();
  const { items, total, subtotal, discount, clear } = useCart();
  const { isReseller, getPrice: getResellerPrice } = useResellerPrice();
  const { currency, setCurrency, refreshRate } = useCurrency();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<PMType | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [profilePhone, setProfilePhone] = useState<string | null>(null);
  const [phoneLoading, setPhoneLoading] = useState(false);
  const { amount: totalConvertedAmount, formatted: totalConvertedFormatted, isVES, exchangeRate: safeExchangeRate } = useCurrencyConverter(total, selectedMethod);
  // Subtotal/discount siguen al método: si es nacional (Pago Móvil / Transferencia) se muestran en Bs.,
  // en cualquier otro caso permanecen en USD. Reversión instantánea al cambiar de método.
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
        setCurrency(persisted.currency);
      } else {
        setCurrency('USD');
      }
    };

    restoreState();
    refreshRate().catch((error) => {
      console.warn('[Checkout] Error refrescando la tasa de cambio:', error);
    });
  }, [open, setCurrency, refreshRate]);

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
    }
  }, [open]);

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
    const ext = file.name.split('.').pop();
    const path = `${user.id}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from('receipts').upload(path, file);
    if (error) {
      toast.error('Error subiendo comprobante');
      setReceiptFile(null);
      setReceiptPreview(null);
      setUploading(false);
      return;
    }
    const { data: urlData } = supabase.storage.from('receipts').getPublicUrl(path);
    setReceiptUrl(urlData.publicUrl);
    setUploading(false);
    toast.success('Comprobante cargado');
  };

  const handleConfirm = async () => {
    // Mutex guard: prevents double-submission even if state hasn't re-rendered yet
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    // Quick validation
    if (!user || !user.id) {
      toast.error('Debes iniciar sesión para confirmar tu compra');
      navigate('/auth', { state: { from: '/cart' } });
      return;
    }

    if (!items || items.length === 0) {
      toast.error('Tu carrito está vacío');
      return;
    }

    if (!selectedMethod) {
      toast.error('Selecciona un método de pago');
      return;
    }

    // SECURITY: Require receipt before confirming
    if (!receiptUrl) {
      toast.error('Debes subir el comprobante de pago antes de confirmar.');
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
      const orderTotal = isReseller
        ? items.reduce((sum, item) => sum + getResellerPrice(item.product.id, item.product.price) * item.quantity, 0)
        : total;
      const orderNotes = isReseller ? `reseller_price:${Number(orderTotal.toFixed(2))}` : undefined;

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
      } as any;
      const { error: orderErr } = await supabase.from('orders').insert(orderPayload);

      if (orderErr) {
        throw new Error(`Order error: ${orderErr.message}`);
      }
      console.debug('[Checkout] Order created');

      // Step 2: Procesar cada item del carrito.
      // - Renovaciones: actualizar la suscripción existente.
      // - Compras nuevas: crear SIEMPRE una fila independiente por unidad (multi-instancia).
      // ⭐ RULE: Asociar receipt a cada suscripción creada en esta transacción
      const renewalItems = items.filter(i => i.product.renewal && i.product.subscription_id);
      const newOrderItems = items.filter(i => !i.product.renewal);
      
      const createdSubscriptionIds: string[] = [];

      for (const item of newOrderItems) {
        for (let i = 0; i < item.quantity; i++) {
          const { data: subData, error: insertError } = await createNewSubscriptionInstance({
            userId: user.id,
            serviceName: item.product.name,
            serviceId: item.product.id,
            status: 'pending_approval',
            durationDays: item.product.duration_days ?? 30,
            receiptUrl: receiptUrl,
          });
          if (insertError) {
            throw new Error(`No se pudo crear la suscripción: ${insertError.message}`);
          }
          if (subData?.id) {
            createdSubscriptionIds.push(subData.id);

            // If this item is a combo service, create combo_subscription_items rows
            // so the admin modal and client dashboard can show per-service credentials.
            try {
              const { data: serviceInfo } = await supabase
                .from('services')
                .select('id, category')
                .ilike('name', item.product.name)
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

      // Create payment_history entry for EACH subscription in this multi-purchase transaction
      // This ensures audit trail is complete and each subscription can be linked to receipt
      try {
        const paymentHistoryNotes = JSON.stringify({
          payment_currency: isVES ? 'VES' : 'USD',
          total_usd: total,
          total_ves: isVES ? parseFloat(totalConvertedAmount.toFixed(2)) : null,
          exchange_rate: isVES ? safeExchangeRate : null,
          transaction_type: 'multi_purchase',
          total_subscriptions: createdSubscriptionIds.length,
        });

        // Create a payment history entry for each subscription
        // If no subscriptions were created (e.g., renewals only), create a single entry
        const paymentHistoryEntries = createdSubscriptionIds.length > 0
          ? createdSubscriptionIds.map(subId => ({
              subscription_id: subId,
              user_id: user.id,
              amount: isVES ? parseFloat(totalConvertedAmount.toFixed(2)) : total,
              receipt_url: receiptUrl,
              method: selectedMethod?.method_name || null,
              notes: paymentHistoryNotes,
              status: 'pending_approval',
            }))
          : [{
              subscription_id: null,
              user_id: user.id,
              amount: isVES ? parseFloat(totalConvertedAmount.toFixed(2)) : total,
              receipt_url: receiptUrl,
              method: selectedMethod?.method_name || null,
              notes: paymentHistoryNotes,
              status: 'pending_approval',
            }];

        const { error: phErr } = await supabase.from('payment_history').insert(paymentHistoryEntries);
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
      const hasOnlyRenewals = newOrderItems.length === 0 && renewalItems.length > 0;
      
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
        const serviceList = newOrderItems
          .map(item => `${item.product.name} x${item.quantity}`)
          .join(', ');
        
        const monto = isVES 
          ? `Bs ${totalConvertedAmount.toFixed(2)}` 
          : `$${total.toFixed(2)}`;
        
        const comprobante = '\n📌 Comprobante: Cargado ✅';
        
        message = `🛒 *NUEVA COMPRA RECIBIDA*

👤 *Cliente:* ${displayName}
📺 *Servicio:* ${serviceList}
💰 *Monto:* ${monto}
${comprobante}`;
      }
      
      const whatsappUrl = getWhatsAppUrl(message);

      clear();
      onOpenChange(false);
      toast.success('✅ Pedido registrado. Envía tu comprobante por WhatsApp.');

      // Navegar al panel de cliente después de la compra/renovación
      navigate('/dashboard', { replace: false });
      
      if (typeof window !== 'undefined') {
        setTimeout(() => {
          window.location.href = whatsappUrl;
        }, 100);
      }
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Error desconocido';
      console.error('[Checkout] Error:', err);
      toast.error(`❌ ${errorMessage}`);
    } finally {
      setSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  const selected = selectedMethod;
  const hasPhone = Boolean(profilePhone);
  const canSubmit = canSubmitCheckout({ selectedMethod, submitting, uploading });
  const confirmLabel = getCheckoutActionLabel({ phoneLoading, hasPhone, receiptUrl });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent suppressHydrationWarning className="border border-white/10 bg-[#05070c]/95 p-0 shadow-[0_0_0_1px_rgba(255,255,255,0.03)] sm:rounded-[24px] max-w-[560px] w-[calc(100%-1rem)]">
        {/* If user is not logged in, show locked view and hide payment details */}
        {!user ? (
          <div className="py-8 px-6 flex flex-col items-center gap-4 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-[18px] border border-primary/20 bg-primary/10 text-primary">
              <svg className="w-8 h-8" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
              <path d="M12 15a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" fill="currentColor" />
              <path d="M7 10V8a5 5 0 1110 0v2h1a1 1 0 011 1v8a1 1 0 01-1 1H6a1 1 0 01-1-1v-8a1 1 0 011-1h1zm2 0h6V8a3 3 0 10-6 0v2z" fill="currentColor" />
              </svg>
            </div>
            <h2 className="font-display text-lg text-white">Inicia sesión para continuar</h2>
            <p className="text-sm text-white/55">Necesitas una cuenta para completar tu compra.</p>

            <div className="w-full flex gap-3 mt-2">
              <button
                onClick={() => { onOpenChange(false); navigate('/auth', { state: { from: '/cart' } }); }}
                className="flex-1 py-3 rounded-[14px] font-semibold text-sm gradient-neon text-primary-foreground transition-all duration-150"
              >
                Iniciar sesión
              </button>
              <button
                onClick={() => { onOpenChange(false); navigate('/auth', { state: { from: '/cart', register: true } }); }}
                className="flex-1 py-3 rounded-[14px] font-semibold text-sm border border-white/10 bg-white/5 text-white/70 hover:bg-white/10 transition-colors duration-150"
              >
                Crear cuenta
              </button>
            </div>
          </div>
        ) : (
          <>
            <DialogHeader className="px-5 pt-5">
              <DialogTitle className="font-display text-lg flex items-center gap-2 text-white">
                <CreditCard className="w-5 h-5 text-primary" />
                Confirmar Pago
              </DialogTitle>
              <DialogDescription className="text-xs text-white/45">
                {selectedMethod ? 'Datos de pago y comprobante' : 'Selecciona tu método de pago preferido'}
              </DialogDescription>
            </DialogHeader>

            {!selectedMethod ? (
              <PaymentMethods
                selectedId={null}
                onSelect={(m) => {
                  setSelectedMethod(m);
                  setCurrency(shouldUseVES(m) ? 'VES' : 'USD');
                }}
              />
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={selectedMethod.id}
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-4"
                >
                  <button
                    onClick={() => { setSelectedMethod(null); setReceiptFile(null); setReceiptPreview(null); setReceiptUrl(null); setCurrency('USD'); }}
                    className="flex items-center gap-1 text-xs text-white/45 hover:text-white transition-colors duration-150"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    Cambiar método
                  </button>

                  {selected && (
                    <PaymentDetailsCard
                      methodName={selected.method_name}
                      methodType={selected.method_type}
                      accountInfo={selected.account_info}
                      instructions={selected.instructions}
                    />
                  )}

                  {/* Receipt upload */}
                  <div className="rounded-[20px] border border-dashed border-white/10 bg-white/5 p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.28em] mb-2 flex items-center gap-1.5 text-white/45">
                      <Upload className="w-3.5 h-3.5 text-primary" />
                      Subir Comprobante de Pago
                    </p>
                    {receiptPreview ? (
                      <div className="relative">
                        <img src={receiptPreview} alt="Comprobante" className="w-full h-20 object-cover rounded-lg" />
                        {uploading && (
                          <div className="absolute inset-0 flex items-center justify-center bg-background/60 rounded-lg">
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
                      <label className="flex flex-col items-center justify-center h-24 rounded-[16px] border border-white/10 bg-white/5 hover:bg-white/10 cursor-pointer transition-colors duration-150">
                        <ImageIcon className="w-6 h-6 text-white/45 mb-1" />
                        <span className="text-[11px] text-white/55">Toca para subir captura</span>
                        <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
                      </label>
                    )}
                  </div>
                </motion.div>
              </AnimatePresence>
            )}

            {(() => {
          const isVESLocal = selected && shouldUseVES(selected);
              return (
                <div className="rounded-[20px] border border-white/10 bg-white/5 p-4 space-y-2">
                  {isVESLocal ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Subtotal:</span>
                        <span className="text-sm">{subtotalDisplay}</span>
                      </div>
                      {discount > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium text-green-600">Descuento (10%):</span>
                          <span className="text-sm text-green-600">-{discountDisplay}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-white/55">Monto a pagar:</span>
                        <span className="font-display font-bold text-lg gold-text">{totalConvertedFormatted}</span>
                      </div>
                      <div className="text-xs text-white/45 text-right">
                        <span>(Equivalente a ${total.toFixed(2)})</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Subtotal:</span>
                        <span className="text-sm">{subtotalDisplay}</span>
                      </div>
                      {discount > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium text-green-600">Descuento (10%):</span>
                          <span className="text-sm text-green-600">-{discountDisplay}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-white/55">Total:</span>
                        <span className="font-display font-bold text-lg gold-text">${total.toFixed(2)}</span>
                      </div>
                    </>
                  )}
                </div>
              );
            })()}

            <button
              onClick={handleConfirm}
              disabled={!canSubmit}
              className={`w-full py-3 rounded-[14px] font-semibold text-sm flex items-center justify-center gap-2 transition-all duration-150 ${
                canSubmit
                  ? 'gradient-neon text-primary-foreground hover:opacity-90 active:scale-[0.99]'
                  : 'bg-white/10 text-white/45 cursor-not-allowed'
              }`}
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <MessageCircle className="w-4 h-4" />
              )}
              {confirmLabel}
            </button>
            {!hasPhone && !phoneLoading && (
              <div className="mt-2 text-xs text-amber-300 text-center">El contacto del perfil no está disponible en este momento, pero puedes continuar con el pago igualmente.</div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CheckoutDialog;
