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
import { formatDurationLabel } from '@/lib/durationVariants';
import { supabase } from '@/integrations/supabase/client';

interface AppSettingRow {
  key: string;
  value: string | null;
}

const CartPage = () => {
  const { items, subtotal, removeItem, setQuantity } = useCart();
  const { formatMoney, convertToVES } = useCurrency();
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

  const bs = (usd: number) => formatMoney(convertToVES(usd), 'VES');

  return (
    <div className="flex min-h-screen flex-col" style={{ background: 'hsl(222 47% 3%)' }}>
      <Header />
      <main className="flex-1 pb-10 pt-[86px] sm:pt-[104px]">
        <div className="vx-wrap" style={{ maxWidth: 1080 }}>
          <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <p className="vx-eyebrow mb-2">Paso 1 de 3</p>
              <h1 className="mb-2 font-display text-3xl font-bold tracking-[-0.02em] text-white md:text-4xl">Tu carrito</h1>
              <p className="text-[13.5px]" style={{ color: 'hsl(220 10% 55%)' }}>
                {items.length} {items.length === 1 ? 'servicio' : 'servicios'} · {itemCount} {itemCount === 1 ? 'unidad' : 'unidades'}
              </p>
            </div>
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-[14px] border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-white/80 transition-colors duration-150 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <ArrowLeft className="h-4 w-4" />
              Seguir comprando
            </Link>
          </div>

          {renewalItems.length > 0 && (
            <div className="mb-6 rounded-[16px] border border-primary/20 bg-primary/10 p-4 text-sm text-primary">
              Renovando servicio: {renewalItems.map(item => item.product.unique_service_id || item.product.subscription_id).join(', ')}. Este pago actualizará la fecha de expiración existente.
            </div>
          )}

          {items.length === 0 ? (
            <div className="rounded-[20px] border border-dashed border-white/15 bg-white/[0.015] px-6 py-14 text-center">
              <ShoppingBag className="mx-auto mb-4 h-12 w-12 text-white/40" />
              <h2 className="mb-1.5 font-display text-[18px] font-bold text-white">Tu carrito está vacío.</h2>
              <p className="mb-5 text-[13px]" style={{ color: 'hsl(220 10% 55%)' }}>Explora el catálogo y añade tu primer servicio.</p>
              <Link
                to="/"
                className="gradient-neon inline-flex items-center justify-center rounded-[14px] px-5 py-3 text-sm font-semibold text-primary-foreground transition-all duration-150 hover:opacity-90"
              >
                Ver catálogo
              </Link>
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[1fr_372px]">
              <section className="flex flex-col gap-2.5">
                {items.map((item, i) => {
                  const lineTotal = item.product.price * item.quantity;
                  const key = item.product.cart_key || item.product.id;
                  return (
                    <motion.article
                      key={key}
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.04 }}
                      className="grid min-w-0 gap-3.5 rounded-[14px] border border-white/10 bg-[rgba(255,255,255,0.025)] p-4 sm:grid-cols-[44px_minmax(0,1fr)_auto] sm:items-center"
                    >
                      <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-[14px] bg-white/5">
                        <img
                          src={item.product.image || '/placeholder.svg'}
                          alt=""
                          className="h-full w-full object-contain p-1"
                        />
                      </div>

                      <div className="min-w-0">
                        <h2 className="truncate font-display text-[14px] font-semibold leading-tight text-white">{item.product.name}</h2>
                        <p className="mt-[3px] truncate text-[11.5px]" style={{ color: 'rgba(255,255,255,0.45)' }}>
                          {item.product.duration_days ? formatDurationLabel(item.product.duration_days) : 'Servicio'} · entrega 20–30 min
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-3.5 sm:justify-end">
                        <div className="inline-flex items-center overflow-hidden rounded-[10px] border border-white/10">
                          <button
                            type="button"
                            onClick={() => setQuantity(key, item.quantity - 1)}
                            className="flex h-7 w-7 items-center justify-center bg-white/[0.04] text-white/75 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                            aria-label="Disminuir cantidad"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[26px] px-2 text-center text-[13px] text-white">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => setQuantity(key, item.quantity + 1)}
                            className="flex h-7 w-7 items-center justify-center bg-white/[0.04] text-white/75 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                            aria-label="Aumentar cantidad"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="min-w-[92px] text-right">
                          <p className="font-display text-[15px] font-bold text-white">{formatMoney(lineTotal, 'USD')}</p>
                          <p className="text-[10.5px]" style={{ color: 'rgba(255,255,255,0.45)' }}>{bs(lineTotal)}</p>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeItem(key)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] text-[#f87171] transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          aria-label={`Eliminar ${item.product.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </motion.article>
                  );
                })}
              </section>

              <aside className="lg:sticky lg:top-[92px] lg:self-start">
                <div className="glass rounded-[20px] p-5">
                  <p className="vx-eyebrow mb-3.5">Resumen del pedido</p>

                  <div className="flex items-baseline justify-between py-[7px] text-[13px]" style={{ color: 'hsl(220 10% 55%)' }}>
                    <span>Subtotal</span>
                    <b className="font-semibold text-white">{formatMoney(subtotal, 'USD')}</b>
                  </div>

                  {localDiscount > 0 && (
                    <div className="flex items-baseline justify-between py-[7px] text-[13px]" style={{ color: 'hsl(220 10% 55%)' }}>
                      <span>Descuento ({discountSettings.percentage}%)</span>
                      <b className="font-semibold" style={{ color: '#4ade80' }}>−{formatMoney(localDiscount, 'USD')}</b>
                    </div>
                  )}

                  <div className="flex items-baseline justify-between py-[7px] text-[13px]" style={{ color: 'hsl(220 10% 55%)' }}>
                    <span>Comisión</span>
                    <b className="font-semibold text-white">$0.00</b>
                  </div>

                  <div className="my-2.5 h-px w-full bg-white/10" />

                  <div className="flex items-end justify-between gap-3 py-[7px]">
                    <span className="text-[14px] text-white">Total</span>
                    <span className="text-right">
                      <span className="block font-display text-[23px] font-bold leading-[1.15] gold-text">
                        {formatMoney(localTotal, 'USD')}
                      </span>
                      <span className="block text-[10.5px]" style={{ color: 'rgba(255,255,255,0.45)' }}>{bs(localTotal)}</span>
                    </span>
                  </div>

                  <button
                    onClick={() => setCheckoutOpen(true)}
                    className="gradient-neon mt-4 w-full rounded-[14px] py-3 text-sm font-semibold text-primary-foreground transition-all duration-150 hover:opacity-90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  >
                    Ir al pago
                  </button>

                  <div className="mt-3.5 flex items-start gap-2.5 rounded-[12px] border border-[rgba(26,111,255,0.2)] bg-[rgba(26,111,255,0.08)] p-3">
                    <Shield className="h-[15px] w-[15px] flex-shrink-0 text-[#60a5fa]" />
                    <p className="text-[11.5px] leading-[1.5]" style={{ color: 'hsl(220 10% 55%)' }}>
                      Pagas por tu canal habitual y subes el comprobante. Verificamos a mano antes de entregar.
                    </p>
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
