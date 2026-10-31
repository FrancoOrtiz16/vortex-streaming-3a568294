import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Trash2, ArrowLeft, ShoppingBag, Minus, Plus, Info, Clock, KeyRound } from 'lucide-react';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import CheckoutDialog from '@/components/shop/CheckoutDialog';
import { CheckoutErrorBoundary } from '@/components/shop/CheckoutErrorBoundary';
import { toast } from 'sonner';
import { formatDurationLabel } from '@/lib/durationVariants';
import { useSEO } from '@/hooks/useSEO';
import { useStockClaim } from '@/hooks/shop/useStockClaim';
import { releaseOneStockUnit } from '@/lib/shop/stockReservations';
import { ImmediateStockLimitModal } from '@/components/shop/ImmediateStockLimitModal';
import { BusinessHoursNotice } from '@/components/shop/BusinessHoursNotice';
import { OwnerCreditOfferModal } from '@/components/shop/OwnerCreditOfferModal';
import { PlanDurationSelector } from '@/components/shop/PlanDurationSelector';

const PLAN_ADJECTIVES: Record<number, string> = {
  15: 'quincenal',
  30: 'mensual',
  90: 'trimestral',
  180: 'semestral',
  365: 'anual',
};

const getPlanBadge = (category: string, durationDays: number) => {
  const isCombo = category?.toLowerCase() === 'combos';
  if (isCombo) {
    const adjective = PLAN_ADJECTIVES[durationDays] ?? formatDurationLabel(durationDays).toLowerCase();
    return `Combo ${adjective}`;
  }
  return formatDurationLabel(durationDays).toLowerCase();
};

const CartPage = () => {
  const { items, count, subtotal, discountBreakdown, gamingCommission, total, removeItem, setQuantity, clear, ownerCreditPercentage, ownerCreditEffectivePercentage, ownerCreditHasBenefit, ownerCreditDecision, isCartReseller, hasBundlePromo, applyOwnerCredit, deferOwnerCredit } = useCart();
  const { formatMoney, rate, convertToVES } = useCurrency();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const { blocked: blockedStock, claimAndAdd, closeModal: closeStockLimitModal } = useStockClaim();
  const renewalItems = items.filter(item => item.product.renewal);

  // Apenas se sabe que hay crédito acumulado sin decisión tomada, se ofrece
  // en un modal — antes se aplicaba solo y en silencio dentro del checkout,
  // sin que el cliente lo viera ni pudiera elegir (ver cartStore.ts). No se
  // le ofrece a un reseller: ya compra a su propio precio y
  // resolveActiveDiscount() ignora el crédito para ellos, así que "aplicar"
  // no cambiaría nada en su total — el saldo igual se le sigue mostrando,
  // informativo, en /dashboard (ownerCreditPercentage no depende de esto).
  const showCreditModal = items.length > 0 && !isCartReseller && !hasBundlePromo && ownerCreditPercentage > 0 && ownerCreditDecision === 'pending';

  useSEO({
    title: 'Tu carrito de compras | Vortex Streaming',
    description: 'Revisa los servicios de streaming y recargas que agregaste, confirma el total en dólares o bolívares y completa tu compra.',
    path: '/cart',
    noindex: true,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.sessionStorage.getItem('vortex_checkout_session_open_v1');
    if (saved === 'true') {
      setCheckoutOpen(true);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem('vortex_checkout_session_open_v1', checkoutOpen ? 'true' : 'false');
  }, [checkoutOpen]);

  useEffect(() => {
    // Si el cliente navega fuera del carrito con el checkout todavía
    // abierto (sin cerrarlo con la X), React desmonta esta página sin que
    // el efecto de arriba llegue a guardar `checkoutOpen=false` — la key
    // queda en 'true' y, al volver a /cart en la misma pestaña, reabre el
    // modal solo. Este cleanup solo corre en un desmonte real de React (una
    // navegación SPA), no en un F5 — un refresh real no ejecuta cleanups.
    return () => {
      if (typeof window === 'undefined') return;
      window.sessionStorage.removeItem('vortex_checkout_session_open_v1');
    };
  }, []);

  // La comisión ya viene incluida en `total` (getCartTotal en cartStore.ts):
  // acá solo se muestra desglosada para que el cliente vea de dónde sale.
  const commission = gamingCommission;
  const localTotal = total;
  const rateLabel = rate.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 pt-8 md:pt-12 pb-12">
        <div className="container mx-auto px-4 max-w-5xl">
          <Link to="/" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mb-6 transition-colors">
            <ArrowLeft className="w-3.5 h-3.5" />
            Seguir comprando
          </Link>

          {items.length > 0 && (
            <p className="text-[11px] font-semibold tracking-widest uppercase text-muted-foreground mb-2">
              Paso 1 de 3
            </p>
          )}
          <h1 className="font-display font-bold text-2xl mb-1">Tu carrito</h1>
          {items.length > 0 && (
            <p className="text-sm text-muted-foreground mb-6">
              {items.length} servicio{items.length !== 1 ? 's' : ''} · {count} unidad{count !== 1 ? 'es' : ''}
            </p>
          )}
          {renewalItems.length > 0 && (
            <div className="mb-4 rounded-2xl border border-primary/30 bg-slate-950/70 p-4 text-sm text-primary">
              Renovando servicio: {renewalItems.map(item => item.product.unique_service_id || item.product.subscription_id).join(', ')}. Este pago actualizará la fecha de expiración existente.
            </div>
          )}

          {items.length === 0 ? (
            <div className="text-center py-16">
              <ShoppingBag className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
              <p className="text-muted-foreground text-sm">Tu carrito está vacío.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-start">
              <div className="space-y-3">
                {items.map((item, i) => {
                  const lineTotal = item.product.price * item.quantity;
                  const key = item.product.cart_key || item.product.id;
                  return (
                    <motion.div
                      key={key}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: i * 0.05 }}
                      className="glass rounded-xl p-4 flex flex-col gap-4 lg:flex-row lg:items-center"
                    >
                      <div className="flex items-center gap-4 flex-1 min-w-0">
                        <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 overflow-hidden bg-secondary/60 border border-border p-1.5">
                          <img
                            src={item.product.image || '/logo192.png'}
                            alt={item.product.name}
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display font-semibold text-sm truncate">{item.product.name}</h3>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {item.product.renewal ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-primary/10 text-primary border border-primary/20">
                                Renovación
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-secondary/60 text-muted-foreground border border-border">
                                {getPlanBadge(item.product.category, item.product.duration_days ?? 30)}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-secondary/60 text-muted-foreground border border-border flex items-center gap-1">
                              <Clock className="w-2.5 h-2.5" />
                              20-30 min
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-secondary/60 text-muted-foreground border border-border">
                              {formatMoney(item.product.price, 'USD')} c/u
                            </span>
                          </div>
                          {item.product.renewal && (
                            <p className="text-[11px] text-primary mt-1">
                              Renovando servicio: {item.product.unique_service_id || item.product.subscription_id}
                            </p>
                          )}
                          {/* Recargas gaming no tienen duración, y el producto en
                              oferta de una promoción de complemento se lleva
                              con descuento solo en su plan. */}
                          {(item.product.renewal || (item.product.product_type !== 'gaming_topup' && !item.product.bundle_promo_id)) && (
                            <PlanDurationSelector
                              product={item.product}
                              formatPrice={(usd) => formatMoney(usd, 'USD')}
                            />
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-4 justify-between lg:justify-end">
                        {!item.product.renewal && (
                          <div className="flex items-center rounded-lg border border-border overflow-hidden">
                            <button
                              onClick={() => {
                                const isCombo = (item.product.category as string) === 'Combos';
                                const isGaming = item.product.product_type === 'gaming_topup';
                                // Best-effort: libera 1 unidad de la reserva de este
                                // servicio (no bloquea la UI si falla, se limpiaría
                                // sola por TTL).
                                if (!isCombo && !isGaming) {
                                  void releaseOneStockUnit(item.product.name);
                                }
                                setQuantity(key, item.quantity - 1);
                              }}
                              disabled={item.quantity <= 1}
                              aria-label={`Quitar una unidad de ${item.product.name}`}
                              className="w-7 h-7 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-8 text-center text-xs font-semibold">{item.quantity}</span>
                            <button
                              onClick={() => {
                                const isCombo = (item.product.category as string) === 'Combos';
                                const isGaming = item.product.product_type === 'gaming_topup';
                                const proceed = () => setQuantity(key, item.quantity + 1);
                                // Los combos dependen del stock de sus servicios
                                // individuales (no de get_public_stock directamente)
                                // y gaming no maneja stock de perfiles — solo se
                                // reclama acá para servicios individuales.
                                if (isCombo || isGaming) {
                                  proceed();
                                  return;
                                }
                                void claimAndAdd(item.product.name, item.quantity, proceed);
                              }}
                              aria-label={`Agregar una unidad de ${item.product.name}`}
                              className="w-7 h-7 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        )}

                        <div className="text-right whitespace-nowrap">
                          <div className="font-display font-bold gold-text text-sm">
                            {formatMoney(lineTotal, 'USD')}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {formatMoney(convertToVES(lineTotal), 'VES')}
                          </div>
                        </div>

                        <button
                          onClick={() => removeItem(key)}
                          aria-label={`Eliminar ${item.product.name} del carrito`}
                          className="p-2 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </motion.div>
                  );
                })}

                <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 flex items-start gap-2.5 text-xs text-muted-foreground">
                  <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <p>
                    Los precios en bolívares se calculan a la tasa del día ({rateLabel} Bs.). Si la tasa cambia antes de que pagues, el monto se recalcula en el checkout.
                  </p>
                </div>
              </div>

              <aside className="glass rounded-xl p-5 space-y-4 lg:sticky lg:top-24">
                <h2 className="text-xs font-bold tracking-widest uppercase text-muted-foreground">
                  Resumen del pedido
                </h2>

                <BusinessHoursNotice />

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">Subtotal</span>
                    <span className="font-display font-semibold text-sm">
                      {formatMoney(subtotal, 'USD')}
                    </span>
                  </div>
                  {discountBreakdown.map(line => (
                    <div key={line.key} className="flex items-start justify-between gap-3 text-green-400">
                      <span className="text-sm">
                        {line.label}
                        {line.alreadyInPrice && (
                          <span className="block text-[11px] text-muted-foreground">Ya aplicado en el precio del producto</span>
                        )}
                      </span>
                      <span className="font-display font-semibold text-sm whitespace-nowrap">
                        {`-${formatMoney(line.amount, 'USD')}`}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">
                      {commission > 0 ? 'Comisión (recargas gaming)' : 'Comisión'}
                    </span>
                    <span className="font-display font-semibold text-sm">
                      {formatMoney(commission, 'USD')}
                    </span>
                  </div>
                </div>

                <div className="border-t border-border pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Total</span>
                    <span className="font-display font-bold text-xl gold-text">
                      {formatMoney(localTotal, 'USD')}
                    </span>
                  </div>
                  <div className="text-right text-xs text-muted-foreground">
                    {formatMoney(convertToVES(localTotal), 'VES')}
                  </div>
                </div>

                <button
                  onClick={() => setCheckoutOpen(true)}
                  className="w-full py-2.5 rounded-xl gradient-neon text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity"
                >
                  Proceder al pago
                </button>

                <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 flex items-start gap-2 text-[11px] text-muted-foreground">
                  <Info className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                  <p>Pagas por tu canal habitual y subes el comprobante. Verificamos a mano antes de entregar.</p>
                </div>

                <div className="space-y-1.5 text-xs text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    Entrega entre 20 y 30 minutos
                  </div>
                  <div className="flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" />
                    Credenciales en tu panel
                  </div>
                </div>

                <button
                  onClick={() => { clear(); toast.info('Carrito vaciado'); }}
                  aria-label="Vaciar carrito"
                  className="w-full flex items-center justify-center gap-1.5 text-xs text-muted-foreground hover:text-destructive transition-colors pt-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Vaciar carrito
                </button>
              </aside>
            </div>
          )}
        </div>
      </main>
      <Footer />
      <CheckoutErrorBoundary key={checkoutOpen ? 'checkout-open' : 'checkout-closed'}>
        <CheckoutDialog open={checkoutOpen} onOpenChange={setCheckoutOpen} />
      </CheckoutErrorBoundary>
      <ImmediateStockLimitModal
        serviceName={blockedStock?.serviceName ?? null}
        alreadyInCart={blockedStock?.alreadyInCart ?? false}
        onClose={closeStockLimitModal}
      />
      <OwnerCreditOfferModal
        open={showCreditModal}
        percentage={ownerCreditPercentage}
        effectivePercentage={ownerCreditEffectivePercentage}
        hasBenefit={ownerCreditHasBenefit}
        onApply={applyOwnerCredit}
        onDefer={deferOwnerCredit}
      />
    </div>
  );
};

export default CartPage;
