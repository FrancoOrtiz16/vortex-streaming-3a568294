import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Trash2, ArrowLeft, ShoppingBag, Shield, Minus, Plus } from 'lucide-react';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import CheckoutDialog from '@/components/shop/CheckoutDialog';
import { CheckoutErrorBoundary } from '@/components/shop/CheckoutErrorBoundary';
import { toast } from 'sonner';
import { formatDurationLabel } from '@/lib/durationVariants';
import { supabase } from '@/integrations/supabase/client';

interface AppSettingRow {
  key: string;
  value: string | null;
}

const CartPage = () => {
  const { items, total, subtotal, discount, removeItem, setQuantity, clear } = useCart();
  const { formatMoney } = useCurrency();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [discountSettings, setDiscountSettings] = useState({
    minItems: 2,
    percentage: 10,
  });
  const renewalItems = items.filter(item => item.product.renewal);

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
    const fetchDiscountSettings = async () => {
      try {
        const { data } = await supabase
          .from('app_settings')
          .select('key,value');
        const rows = (data as AppSettingRow[] | null) || [];
        if (rows.length) {
          const minRow = rows.find((r) => r.key === 'discount_min_items');
          const pctRow = rows.find((r) => r.key === 'discount_percentage');
          setDiscountSettings({
            minItems: Number(minRow?.value ?? 2),
            percentage: Number(pctRow?.value ?? 10),
          });
        }
      } catch {
        // mantener valores por defecto si falla
      }
    };
    fetchDiscountSettings();
  }, []);

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const localDiscount = itemCount >= discountSettings.minItems
    ? subtotal * (discountSettings.percentage / 100)
    : 0;
  const localTotal = subtotal - localDiscount;

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'hsl(222 47% 3%)' }}>
      <Header />
      <main className="flex-1 pt-24 pb-12">
        <div className="mx-auto max-w-[1080px] px-4 md:px-7">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between mb-6">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-[0.34em] text-primary/60 mb-2">PASO 1 DE 3</p>
              <h1 className="font-display font-bold text-3xl md:text-4xl tracking-[-0.03em] text-white mb-2">Tu carrito</h1>
              <p className="text-sm text-white/60">{items.length} {items.length === 1 ? 'servicio' : 'servicios'} · {itemCount} {itemCount === 1 ? 'unidad' : 'unidades'}</p>
            </div>
            <Link
              to="/catalog"
              className="inline-flex items-center gap-2 rounded-[14px] border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white transition-colors duration-150"
            >
              <ArrowLeft className="w-4 h-4" />
              Seguir comprando
            </Link>
          </div>

          {renewalItems.length > 0 && (
            <div className="mb-6 rounded-[20px] border border-primary/20 bg-primary/10 p-4 text-sm text-primary">
              Renovando servicio: {renewalItems.map(item => item.product.unique_service_id || item.product.subscription_id).join(', ')}. Este pago actualizará la fecha de expiración existente.
            </div>
          )}

          {items.length === 0 ? (
            <div className="rounded-[24px] border border-dashed border-white/20 bg-white/5 px-6 py-16 text-center">
              <ShoppingBag className="w-14 h-14 mx-auto text-white/45 mb-4" />
              <h2 className="text-xl font-semibold text-white mb-2">Tu carrito está vacío.</h2>
              <p className="text-sm text-white/60 mb-5">Explora el catálogo y añade tu primer servicio.</p>
              <Link
                to="/catalog"
                className="inline-flex items-center justify-center rounded-[16px] gradient-neon px-5 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-all duration-150"
              >
                Ver catálogo
              </Link>
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[1fr_372px]">
              <section className="space-y-4">
                {items.map((item, i) => (
                  <motion.article
                    key={item.product.cart_key || item.product.id}
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.04 }}
                    className="rounded-[20px] border border-white/10 bg-[rgba(255,255,255,0.025)] p-4 grid gap-4 lg:grid-cols-[44px_1fr_auto] lg:items-center min-w-0"
                  >
                    <div className="h-11 w-11 rounded-[14px] bg-white/5 overflow-hidden flex items-center justify-center">
                      <img
                        src={item.product.image || '/logo192.png'}
                        alt={item.product.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 space-y-2">
                      <div className="min-w-0">
                        <h2 className="font-display font-semibold text-sm leading-tight text-white truncate">{item.product.name}</h2>
                        <p className="text-[11.5px] text-white/55 mt-1 truncate">
                          Plan · {item.product.duration_days ? formatDurationLabel(item.product.duration_days) : 'Servicio'} · entrega 20–30 min
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-3 items-center">
                        <div className="inline-flex items-center rounded-[10px] border border-white/10 bg-white/5 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setQuantity(item.product.cart_key || item.product.id, item.quantity - 1)}
                            className="h-7 w-7 flex items-center justify-center text-white/75 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                            aria-label="Disminuir cantidad"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-3 text-sm text-white">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => setQuantity(item.product.cart_key || item.product.id, item.quantity + 1)}
                            className="h-7 w-7 flex items-center justify-center text-white/75 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                            aria-label="Aumentar cantidad"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-[11px] text-white/50">Precio por unidad</div>
                      </div>
                    </div>
                    <div className="flex flex-col gap-3 items-end justify-between text-right min-w-0">
                      <div className="min-w-0">
                        <p className="font-display font-semibold text-sm text-white truncate">
                          {formatMoney(item.product.price * item.quantity, 'USD')}
                        </p>
                        <p className="text-[11px] text-white/55 truncate">
                          {formatMoney(item.product.price * item.quantity, 'VES')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(item.product.cart_key || item.product.id)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-[14px] text-[#f87171] hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                        aria-label="Eliminar servicio"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </motion.article>
                ))}
              </section>

              <aside className="lg:sticky lg:top-[92px] lg:self-start">
                <div className="glass rounded-[20px] p-5 space-y-5">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.28em] text-white/60 mb-3">RESUMEN DEL PEDIDO</p>
                    <div className="space-y-3 text-sm text-white/70">
                      <div className="flex items-center justify-between">
                        <span>Subtotal</span>
                        <span>{formatMoney(subtotal, 'USD')}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Comisión</span>
                        <span>$0.00</span>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4">
                    <div className="flex items-center justify-between text-sm text-white/70 mb-3">
                      <span>Total</span>
                      <span className="font-display font-bold text-lg gold-text">{formatMoney(localTotal, 'USD')}</span>
                    </div>
                    <div className="rounded-[16px] overflow-hidden bg-[#05070c] p-2">
                      <div className="rounded-[16px] bg-white/5 p-4">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-[11px] uppercase tracking-[0.28em] text-white/50 mb-2">Total a pagar</p>
                            <p className="text-2xl font-display font-semibold text-white">{formatMoney(localTotal, 'USD')}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => setCheckoutOpen(true)}
                    className="w-full py-3 rounded-[16px] gradient-neon text-primary-foreground font-semibold text-sm hover:opacity-90 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  >
                    Ir al pago
                  </button>

                  <div className="rounded-[12px] border border-[rgba(26,111,255,0.2)] bg-[rgba(26,111,255,0.08)] p-4 text-sm text-white/75">
                    <div className="flex items-start gap-3 mb-2">
                      <Shield className="w-5 h-5 text-[#60a5fa] flex-shrink-0" />
                      <p className="leading-5">
                        Pagas por tu canal habitual y subes el comprobante. Verificamos a mano antes de entregar.
                      </p>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          )}
        </div>
      </main>
      <Footer />
      <CheckoutErrorBoundary key={checkoutOpen ? 'checkout-open' : 'checkout-closed'}>
        <CheckoutDialog open={checkoutOpen} onOpenChange={setCheckoutOpen} />
      </CheckoutErrorBoundary>
    </div>
  );
};

export default CartPage;
