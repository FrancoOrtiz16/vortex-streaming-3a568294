import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Trash2, ArrowLeft, ShoppingBag } from 'lucide-react';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import CheckoutDialog from '@/components/shop/CheckoutDialog';
import { CheckoutErrorBoundary } from '@/components/shop/CheckoutErrorBoundary';
import { toast } from 'sonner';
import { formatDurationLabel } from '@/lib/durationVariants';
import { supabase } from '@/integrations/supabase/client';

const CartPage = () => {
  const { items, total, subtotal, discount, removeItem, clear } = useCart();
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
          .from('app_settings' as any)
          .select('key,value')
          .in('key', ['discount_min_items', 'discount_percentage']);
        const rows = (data as any[] | null) || [];
        if (rows.length) {
          const minRow = rows.find((r: any) => r.key === 'discount_min_items');
          const pctRow = rows.find((r: any) => r.key === 'discount_percentage');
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
          <Link to="/" className="inline-flex items-center gap-1 text-[11px] uppercase tracking-[0.28em] text-white/45 hover:text-white mb-6 transition-colors duration-150">
            <ArrowLeft className="w-3.5 h-3.5" />
            Seguir comprando
          </Link>

          <h1 className="font-display font-bold text-2xl md:text-3xl mb-6 tracking-[-0.02em]">Tu Carrito</h1>
          {renewalItems.length > 0 && (
            <div className="mb-4 rounded-[18px] border border-primary/20 bg-primary/10 p-4 text-sm text-primary">
              Renovando servicio: {renewalItems.map(item => item.product.unique_service_id || item.product.subscription_id).join(', ')}. Este pago actualizará la fecha de expiración existente.
            </div>
          )}

          {items.length === 0 ? (
            <div className="rounded-[24px] border border-white/10 bg-white/5 px-6 py-16 text-center">
              <ShoppingBag className="w-12 h-12 mx-auto text-white/45 mb-4" />
              <p className="text-sm text-white/70">Tu carrito está vacío.</p>
            </div>
          ) : (
            <>
              <div className="space-y-3 mb-6">
                {items.map((item, i) => (
                  <motion.div
                    key={item.product.id}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="rounded-[20px] border border-white/10 bg-white/5 p-4 flex flex-col gap-4 lg:flex-row lg:items-center"
                  >
                    <div className="flex items-center gap-4 flex-1">
                      <img
                        src={item.product.image || '/logo192.png'}
                        alt={item.product.name}
                        className="w-16 h-12 rounded-lg object-cover"
                      />
                      <div className="min-w-0">
                        <h3 className="font-display font-semibold text-sm truncate">{item.product.name}</h3>
                        {item.product.description && (
                          <p className="text-[11px] text-white/55 truncate">{item.product.description}</p>
                        )}
                        <p className="text-xs text-white/45">Cant: {item.quantity}</p>
                        {!!item.product.duration_days && !item.product.renewal && (
                          <p className="text-[11px] text-primary mt-1">
                            Duración: {formatDurationLabel(item.product.duration_days ?? 30)}
                          </p>
                        )}
                        {item.product.renewal && (
                          <p className="text-[11px] text-primary mt-1">
                            Renovando servicio: {item.product.unique_service_id || item.product.subscription_id}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 justify-between">
                      <span className="font-display font-bold gold-text text-sm whitespace-nowrap">
                        {formatMoney(item.product.price * item.quantity, 'USD')}
                      </span>
                      <button
                        onClick={() => removeItem(item.product.cart_key || item.product.id)}
                        className="p-2 rounded-[10px] hover:bg-white/10 text-white/45 hover:text-white transition-colors duration-150"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </div>

              <div className="rounded-[20px] border border-white/10 bg-white/5 p-4 space-y-2 mb-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-white/45">Subtotal</span>
                  <span className="font-display font-semibold text-sm">
                    {formatMoney(subtotal, 'USD')}
                  </span>
                </div>
                {localDiscount > 0 && (
                  <div className="flex items-center justify-between text-green-400">
                    <span className="text-sm">
                      Descuento {discountSettings.percentage}% ({discountSettings.minItems}+ productos)
                    </span>
                    <span className="font-display font-semibold text-sm">
                      {`-${formatMoney(localDiscount, 'USD')}`}
                    </span>
                  </div>
                )}
                <div className="border-t border-border pt-2 flex items-center justify-between">
                  <span className="text-sm font-medium text-white/70">Total</span>
                  <span className="font-display font-bold text-xl gold-text">
                    {formatMoney(localTotal, 'USD')}
                  </span>
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => { clear(); toast.info('Carrito vaciado'); }}
                  className="px-4 py-2.5 rounded-[14px] border border-white/10 text-sm font-medium hover:bg-white/10 transition-colors duration-150"
                >
                  Vaciar
                </button>
                <button
                  onClick={() => setCheckoutOpen(true)}
                  className="flex-1 py-2.5 rounded-[14px] gradient-neon text-primary-foreground font-semibold text-sm hover:opacity-90 transition-all duration-150 active:scale-95"
                >
                  Proceder al Pago
                </button>
              </div>
            </>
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
