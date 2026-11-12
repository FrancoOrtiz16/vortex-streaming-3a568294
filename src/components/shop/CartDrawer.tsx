import { useEffect } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, Info, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import { getPlanBadge, useCartLineActions } from '@/hooks/shop/useCartLineActions';
import { ImmediateStockLimitModal } from '@/components/shop/ImmediateStockLimitModal';
import ServiceLogo from '@/components/shop/ServiceLogo';
import { getServiceStyles } from '@/lib/serviceStyles';

interface CartDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Carrito lateral para celular y tablet (lo abre "Carrito" en la barra
 * inferior). Muestra las mismas líneas y el mismo resumen que la página del
 * carrito, con el formato de esa página (etiqueta del plan, "20-30 min",
 * precio c/u, cantidad y precio en dorado). El pago se hace en /cart: "Proceder
 * al pago" lleva ahí y abre el checkout, así ese flujo (crédito acumulado,
 * reserva de la sesión de pago) sigue en un solo lugar.
 */
const CartDrawer = ({ open, onOpenChange }: CartDrawerProps) => {
  // z-50 como el resto de los diálogos: así el aviso de stock, que se abre
  // después, queda encima. Mientras está abierto se ocultan la barra
  // inferior y el botón de WhatsApp (clase en el body, ver index.css).
  useEffect(() => {
    document.body.classList.toggle('cart-drawer-open', open);
    return () => document.body.classList.remove('cart-drawer-open');
  }, [open]);

  const { items, count, subtotal, discountBreakdown, gamingCommission, total, removeItem, clear } = useCart();
  const { formatMoney, convertToVES, rate } = useCurrency();
  const { decrement, increment, blocked, closeModal } = useCartLineActions();
  const navigate = useNavigate();
  const rateLabel = rate.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const goToCheckout = () => {
    onOpenChange(false);
    navigate('/cart', { state: { openCheckout: true } });
  };

  return (
    <>
      <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 right-0 z-50 flex w-[min(420px,100%)] flex-col border-l border-[#283042] bg-[#080b12] pt-[env(safe-area-inset-top,0px)] shadow-2xl outline-none duration-300 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right"
          >
            <div className="flex items-center justify-between border-b border-[#1c2230] px-5 py-4">
              <div>
                <DialogPrimitive.Title className="font-display text-xl font-semibold text-white">Tu carrito</DialogPrimitive.Title>
                {items.length > 0 && (
                  <p className="text-xs text-[#647086]">
                    {items.length} servicio{items.length !== 1 ? 's' : ''} · {count} unidad{count !== 1 ? 'es' : ''}
                  </p>
                )}
              </div>
              <DialogPrimitive.Close
                aria-label="Cerrar carrito"
                className="grid h-9 w-9 place-items-center rounded-full border border-[#283042] text-[#98a1b3] outline-none transition hover:text-white focus-visible:ring-2 focus-visible:ring-[#1a8cff]"
              >
                <X className="h-4 w-4" />
              </DialogPrimitive.Close>
            </div>

            {items.length === 0 ? (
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
                <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-4">
                  {items.map((item) => {
                    const key = item.product.cart_key || item.product.id;
                    const lineTotal = item.product.price * item.quantity;
                    return (
                      <div key={key} className="rounded-xl border border-[#1c2230] bg-[#0f131b] p-3">
                        <div className="flex items-start gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-secondary/60 p-1.5">
                            {/* Mismo logo que la tarjeta: se aclara si se pierde contra el fondo. */}
                            <ServiceLogo
                              src={item.product.image || '/logo192.png'}
                              alt={item.product.name}
                              accent={getServiceStyles(item.product.name).accent}
                              className="h-full w-full object-contain"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate font-display text-sm font-semibold text-white">{item.product.name}</h3>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {item.product.renewal ? (
                                <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">Renovación</span>
                              ) : (
                                <span className="rounded-full border border-border bg-secondary/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  {getPlanBadge(item.product.category, item.product.duration_days ?? 30)}
                                </span>
                              )}
                              <span className="flex items-center gap-1 rounded-full border border-border bg-secondary/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                <Clock className="h-2.5 w-2.5" />
                                20-30 min
                              </span>
                              <span className="rounded-full border border-border bg-secondary/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                {formatMoney(item.product.price, 'USD')} c/u
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeItem(key)}
                            aria-label={`Eliminar ${item.product.name} del carrito`}
                            className="-mr-1 -mt-1 rounded-lg p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-3 flex items-center justify-between">
                          {item.product.renewal ? (
                            <span className="text-[11px] text-primary">Renueva tu servicio actual</span>
                          ) : (
                            <div className="flex items-center overflow-hidden rounded-lg border border-border">
                              <button
                                type="button"
                                onClick={() => decrement(item)}
                                disabled={item.quantity <= 1}
                                aria-label={`Quitar una unidad de ${item.product.name}`}
                                className="flex h-8 w-8 items-center justify-center text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="w-8 text-center text-xs font-semibold">{item.quantity}</span>
                              <button
                                type="button"
                                onClick={() => increment(item)}
                                aria-label={`Agregar una unidad de ${item.product.name}`}
                                className="flex h-8 w-8 items-center justify-center text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                          <div className="whitespace-nowrap text-right">
                            <div className="font-display text-sm font-bold gold-text">{formatMoney(lineTotal, 'USD')}</div>
                            <div className="text-[11px] text-muted-foreground">{formatMoney(convertToVES(lineTotal), 'VES')}</div>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/5 p-3 text-[11px] text-muted-foreground">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    <p>Los precios en bolívares se calculan a la tasa del día ({rateLabel} Bs.). Si la tasa cambia antes de que pagues, el monto se recalcula en el checkout.</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => { clear(); toast.info('Carrito vaciado'); }}
                    className="flex w-full items-center justify-center gap-1.5 pt-1 text-xs text-muted-foreground transition-colors hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Vaciar carrito
                  </button>
                </div>

                <div className="space-y-2 border-t border-[#1c2230] px-5 pb-[calc(16px+env(safe-area-inset-bottom,0px))] pt-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span className="font-display font-semibold">{formatMoney(subtotal, 'USD')}</span>
                  </div>
                  {discountBreakdown.map((line) => (
                    <div key={line.key} className="flex items-start justify-between gap-3 text-sm text-green-400">
                      <span>
                        {line.label}
                        {line.alreadyInPrice && (
                          <span className="block text-[11px] text-muted-foreground">Ya aplicado en el precio del producto</span>
                        )}
                      </span>
                      <span className="whitespace-nowrap font-display font-semibold">{`-${formatMoney(line.amount, 'USD')}`}</span>
                    </div>
                  ))}
                  {gamingCommission > 0 && (
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Comisión (recargas gaming)</span>
                      <span className="font-display font-semibold">{formatMoney(gamingCommission, 'USD')}</span>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between border-t border-[#1c2230] pt-2">
                    <span className="text-sm font-medium text-white">Total</span>
                    <span className="font-display text-xl font-bold gold-text">{formatMoney(total, 'USD')}</span>
                  </div>
                  <div className="text-right text-xs text-muted-foreground">{formatMoney(convertToVES(total), 'VES')}</div>

                  <button
                    type="button"
                    onClick={goToCheckout}
                    className="mt-1 w-full rounded-xl py-3 text-sm font-semibold text-primary-foreground gradient-neon transition-opacity hover:opacity-90"
                  >
                    Proceder al pago
                  </button>
                  <Link
                    to="/cart"
                    onClick={() => onOpenChange(false)}
                    className="block text-center text-xs text-[#98a1b3] transition hover:text-white"
                  >
                    Ver carrito completo
                  </Link>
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
    </>
  );
};

export default CartDrawer;
