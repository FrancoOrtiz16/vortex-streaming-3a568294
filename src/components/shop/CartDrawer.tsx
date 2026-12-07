import { useEffect, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ShoppingBag, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import { getVesCheckoutTotals } from '@/lib/vesCheckoutRates';
import { useCartLineActions } from '@/hooks/shop/useCartLineActions';
import { ImmediateStockLimitModal } from '@/components/shop/ImmediateStockLimitModal';
import CartLineItem from '@/components/shop/CartLineItem';
import PromoCodeBox from '@/components/shop/PromoCodeBox';
import CheckoutDialog from '@/components/shop/CheckoutDialog';
import { CheckoutErrorBoundary } from '@/components/shop/CheckoutErrorBoundary';
import { OwnerCreditOfferModal } from '@/components/shop/OwnerCreditOfferModal';

interface CartDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Carrito lateral para celular y tablet (lo abre "Carrito" en la barra
 * inferior). Angosto (deja ver la página detrás) y con las mismas líneas que
 * la página del carrito (CartLineItem, formato original). Todo se completa
 * aquí: código de descuento (PromoCodeBox), crédito acumulado y el pago
 * (el mismo checkout de /cart, dentro del panel: método, datos e
 * instrucciones, y comprobante). Solo se va a /cart con "Ver carrito
 * completo".
 */
const CartDrawer = ({ open, onOpenChange }: CartDrawerProps) => {
  // z-50 como el resto de los diálogos: así el aviso de stock, que se abre
  // después, queda encima. Mientras está abierto se ocultan la barra
  // inferior y el botón de WhatsApp (clase en el body, ver index.css).
  useEffect(() => {
    document.body.classList.toggle('cart-drawer-open', open);
    return () => document.body.classList.remove('cart-drawer-open');
  }, [open]);

  const { items, count, subtotal, discountBreakdown, gamingCommission, total, clear, ownerCreditPercentage, ownerCreditEffectivePercentage, ownerCreditHasBenefit, ownerCreditDecision, isCartReseller, hasBundlePromo, applyOwnerCredit, deferOwnerCredit } = useCart();
  const { formatMoney, rate, purchaseRate } = useCurrency();
  const vesAmounts = getVesCheckoutTotals(items, total, discountBreakdown, rate, purchaseRate);
  const { decrement, increment, blocked, closeModal } = useCartLineActions();
  const navigate = useNavigate();
  const rateLabel = rate.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // El pago se hace dentro del mismo panel, sin ventanas flotantes:
  // "Proceder al pago" cambia a la vista de pago (el mismo checkout de /cart,
  // variant="inline") y la flecha vuelve al carrito. Al cerrar el panel se
  // vuelve a empezar por el carrito.
  const [view, setView] = useState<'cart' | 'checkout'>('cart');
  const goToCheckout = () => setView('checkout');
  useEffect(() => {
    if (!open) setView('cart');
  }, [open]);
  const inCheckout = view === 'checkout' && items.length > 0;

  // Crédito acumulado sin decidir: se ofrece igual que en /cart.
  const showCreditModal = open && items.length > 0 && !isCartReseller && !hasBundlePromo && ownerCreditPercentage > 0 && ownerCreditDecision === 'pending';

  return (
    <>
      <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 right-0 z-50 flex w-[min(360px,88vw)] flex-col border-l border-[#283042] bg-[#080b12] pt-[env(safe-area-inset-top,0px)] shadow-2xl outline-none duration-300 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#1c2230] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                {inCheckout && (
                  <button
                    type="button"
                    onClick={() => setView('cart')}
                    aria-label="Volver al carrito"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#283042] text-[#98a1b3] outline-none transition hover:text-white focus-visible:ring-2 focus-visible:ring-[#1a8cff]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}
                <div className="min-w-0">
                  <DialogPrimitive.Title className="font-display text-lg font-semibold text-white">
                    {inCheckout ? 'Pago' : 'Tu carrito'}
                  </DialogPrimitive.Title>
                  {items.length > 0 && (
                    <p className="text-xs text-[#647086]">
                      {inCheckout
                        ? 'Elige cómo quieres pagar'
                        : `${items.length} servicio${items.length !== 1 ? 's' : ''} · ${count} unidad${count !== 1 ? 'es' : ''}`}
                    </p>
                  )}
                </div>
              </div>
              <DialogPrimitive.Close
                aria-label="Cerrar carrito"
                className="grid h-8 w-8 place-items-center rounded-full border border-[#283042] text-[#98a1b3] outline-none transition hover:text-white focus-visible:ring-2 focus-visible:ring-[#1a8cff]"
              >
                <X className="h-4 w-4" />
              </DialogPrimitive.Close>
            </div>

            {inCheckout ? (
              // Mismo checkout que /cart, dentro del panel. Se monta de cero
              // cada vez que se entra a esta vista (ver el cleanup de
              // CheckoutDialog).
              <CheckoutErrorBoundary>
                <CheckoutDialog variant="inline" open onOpenChange={(next) => { if (!next) setView('cart'); }} />
              </CheckoutErrorBoundary>
            ) : items.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                <ShoppingBag className="h-12 w-12 text-[#647086]" />
                <p className="text-sm text-[#98a1b3]">Tu carrito está vacío.</p>
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    navigate('/', { state: { scrollTo: 'catalogo' } });
                  }}
                  className="mt-1 rounded-xl border border-[#283042] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/5"
                >
                  Ver catálogo
                </button>
              </div>
            ) : (
              <>
                <div className="flex-1 space-y-2 overflow-y-auto p-3">
                  {items.map((item, i) => (
                    <CartLineItem
                      key={item.product.cart_key || item.product.id}
                      item={item}
                      index={i}
                      compact
                      onDecrement={() => decrement(item)}
                      onIncrement={() => increment(item)}
                    />
                  ))}
                </div>

                {/* Resumen: líneas de detalle en letra chica, total destacado
                    con su equivalente en Bs. y la tasa en la misma línea, botón
                    de pago y dos enlaces discretos. */}
                <div className="border-t border-[#1c2230] px-4 pb-[calc(12px+env(safe-area-inset-bottom,0px))] pt-3">
                  <div className="mb-3">
                    <PromoCodeBox />
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#98a1b3]">Subtotal</span>
                      <span className="font-display font-semibold text-white">{formatMoney(subtotal, 'USD')}</span>
                    </div>
                    {discountBreakdown.map((line) => (
                      <div key={line.key} className="flex items-start justify-between gap-3 text-green-400">
                        <span>
                          {line.label}
                          {line.alreadyInPrice && (
                            <span className="block text-[10px] text-muted-foreground">Ya aplicado en el precio del producto</span>
                          )}
                        </span>
                        <span className="whitespace-nowrap font-display font-semibold">{`-${formatMoney(line.amount, 'USD')}`}</span>
                      </div>
                    ))}
                    {gamingCommission > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="text-[#98a1b3]">Comisión (recargas)</span>
                        <span className="font-display font-semibold text-white">{formatMoney(gamingCommission, 'USD')}</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-2.5 border-t border-[#1c2230] pt-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-white">Total</span>
                      <span className="font-display text-xl font-bold leading-none gold-text">{formatMoney(total, 'USD')}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-[#647086]">
                      <span>{vesAmounts.savingsVes > 0 ? 'Tasa promo en compras nuevas' : `Tasa del día: ${rateLabel} Bs.`}</span>
                      <span className="text-[#98a1b3]">{formatMoney(vesAmounts.totalVes, 'VES')}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={goToCheckout}
                    className="mt-3 h-11 w-full rounded-xl text-sm font-semibold text-primary-foreground gradient-neon transition-opacity hover:opacity-90"
                  >
                    Proceder al pago
                  </button>
                  <div className="mt-2 flex items-center justify-between text-[11px]">
                    <button
                      type="button"
                      onClick={() => { clear(); toast.info('Carrito vaciado'); }}
                      className="flex items-center gap-1 text-[#647086] transition-colors hover:text-destructive"
                    >
                      <Trash2 className="h-3 w-3" />
                      Vaciar carrito
                    </button>
                    <Link
                      to="/cart"
                      onClick={() => onOpenChange(false)}
                      className="text-[#98a1b3] transition hover:text-white"
                    >
                      Ver carrito completo →
                    </Link>
                  </div>
                </div>
              </>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <ImmediateStockLimitModal
        serviceName={blocked?.serviceName ?? null}
        alreadyInCart={blocked?.alreadyInCart ?? false}
        onClose={closeModal}
      />
      <OwnerCreditOfferModal
        open={showCreditModal}
        percentage={ownerCreditPercentage}
        effectivePercentage={ownerCreditEffectivePercentage}
        hasBenefit={ownerCreditHasBenefit}
        onApply={applyOwnerCredit}
        onDefer={deferOwnerCredit}
      />
    </>
  );
};

export default CartDrawer;
