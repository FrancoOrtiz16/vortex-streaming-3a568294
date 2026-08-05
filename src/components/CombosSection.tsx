import { ArrowRight } from 'lucide-react';
import { useMemo } from 'react';
import { useProducts } from '@/hooks/useProducts';
import { useServices } from '@/hooks/useServices';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';

const CombosSection = () => {
  const { products } = useProducts();
  const { services } = useServices({ includeUnavailable: true });
  const { addItem } = useCart();
  const { convertToVES, formatMoney } = useCurrency();

  const primeProduct = useMemo(
    () => products.find((product) => /prime.*video/i.test(product.name) && /1\s*mes/i.test(product.plan_type || '')),
    [products],
  );
  const maxProduct = useMemo(
    () => products.find((product) => /\bmax\b/i.test(product.name) && /1\s*mes/i.test(product.plan_type || '')),
    [products],
  );
  const comboProduct = useMemo(
    () => services.find(
      (service) => service.is_available && /prime.*video.*max|max.*prime.*video|prime video \+ max/i.test(service.name),
    ),
    [services],
  );
  const upcomingCombo = useMemo(
    () => services.find(
      (service) => !service.is_available && service.category === 'Combos',
    ),
    [services],
  );

  const comboPriceUSD = comboProduct?.price ?? 0;
  const comboPriceVES = convertToVES(comboPriceUSD);
  const savingsUSD = useMemo(() => {
    if (!comboProduct || !primeProduct || !maxProduct) return 0;
    const totalPrice = primeProduct.price + maxProduct.price;
    return Math.max(0, totalPrice - comboProduct.price);
  }, [primeProduct, maxProduct, comboProduct]);
  const savingsVES = convertToVES(savingsUSD);

  const handleAddCombo = () => {
    if (!comboProduct) return;
    addItem({
      id: comboProduct.id,
      name: comboProduct.name,
      description: comboProduct.description,
      price: comboProduct.price,
      category: comboProduct.category,
      image: comboProduct.image || '/placeholder.svg',
      badge: comboProduct.badge || undefined,
      cart_key: comboProduct.id,
    });
  };

  return (
    <section className="py-12">
      <div className="container mx-auto px-4">
        <div className="flex flex-col gap-6 lg:gap-8 lg:flex-row lg:items-end justify-between mb-8">
          <div>
            <span className="text-xs uppercase tracking-[0.3em] text-[#8f97b3]">COMBOS</span>
            <h2 className="mt-3 text-3xl md:text-4xl font-bold text-white leading-tight">
              Dos plataformas, { }
              <span
                style={{
                  fontFamily: 'Space Grotesk, sans-serif',
                  fontSize: 'inherit',
                  lineHeight: 'inherit',
                  color: '#DDAC3C',
                  fontWeight: 700,
                }}
              >
                un solo pago
              </span>
            </h2>
          </div>
          <div className="text-sm text-[#a4b1d7] max-w-xl">
            Elige el combo que más te convenga y recibe tus credenciales en 20–30 min. Todo con pago manual y precios claros en USD y Bs.
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-[1.45fr_0.9fr] gap-5">
          <div
            className="rounded-[16px] border p-6 shadow-[0_20px_50px_rgba(0,0,0,0.35)]"
            style={{
              borderColor: '#5822b4',
              backgroundImage: 'radial-gradient(circle at top left, rgba(82, 50, 255, 0.16), transparent 24%), radial-gradient(circle at top right, rgba(79, 70, 229, 0.08), transparent 18%), linear-gradient(180deg, rgba(16, 8, 46, 0.94) 0%, rgba(10, 4, 26, 0.85) 40%, rgba(6, 4, 22, 0.98) 100%)',
              backgroundColor: '#04050f',
            }}
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-4">
                  <span className="text-[11px] uppercase tracking-[0.4em] text-[#8f97b3]">Combo mensual</span>
                  <span className="inline-flex items-center rounded-full bg-[#1b2a56] px-3 py-1 text-[11px] font-semibold text-[#8dd8ff] uppercase tracking-[0.18em]">
                    NUEVO
                  </span>
                </div>
                <h3 className="text-3xl font-semibold text-white">Prime Video + Max</h3>
                <p className="mt-3 text-sm text-[#b8c0df] max-w-xl">Dos plataformas en una sola compra, con entrega en 20–30 min.</p>
              </div>
              <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-[#6ba5fa] bg-[#0c1c3d] px-3 py-1 text-xs font-medium text-[#6ba5fa]">Prime Video</span>
                  <span className="rounded-full border border-[#6ba5fa] bg-[#0c1c3d] px-3 py-1 text-xs font-medium text-[#6ba5fa]">Max</span>
                </div>
                <span className="rounded-full border border-[#5a4316] bg-[#251b0d] px-3 py-1 text-xs font-semibold text-[#f8c348] shadow-[0_0_10px_rgba(248,195,72,0.5)]">
                  Ahorras ${savingsUSD.toFixed(2)} / {formatMoney(savingsVES, 'VES')}
                </span>
              </div>
              <p className="text-sm text-[#b8c0df] max-w-xl">Dos plataformas en una sola compra, con entrega en 20–30 min.</p>
            </div>
          </div>

            <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="text-[44px] font-semibold text-[#7dd3fc] leading-none drop-shadow-[0_0_18px_rgba(125,211,252,0.8)]">${comboPriceUSD.toFixed(2)}</div>
                <div className="mt-2 text-sm text-[#ddac3c] drop-shadow-[0_0_12px_rgba(221,172,60,0.75)]">{formatMoney(comboPriceVES, 'VES')}</div>
              </div>
              <button
                type="button"
                onClick={handleAddCombo}
                disabled={!comboProduct}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-[#6ba5fa] bg-[#06112b] px-6 py-3 text-sm font-semibold text-[#6ba5fa] shadow-[0_0_18px_rgba(106,165,250,0.35)] transition duration-200 hover:bg-[#0b1f48] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                Añadir
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="rounded-[32px] border border-[rgba(255,255,255,0.08)] bg-[#090a12] p-6 shadow-[0_20px_40px_rgba(0,0,0,0.25)]">
            {upcomingCombo ? (
              <>
                <div className="text-xs uppercase tracking-[0.35em] text-[#8f97b3]">PRÓXIMAMENTE</div>
                <h3 className="mt-4 text-xl font-semibold text-white">{upcomingCombo.name}</h3>
                <p className="mt-3 text-sm text-[#b8c0df]">{upcomingCombo.description || 'Combo en inventario pendiente de lanzamiento.'}</p>
                <div className="mt-6 rounded-2xl border border-[#2d3254] bg-white/5 p-4 text-sm text-[#c3caf8]">
                  Este combo está marcado como próximamente en inventario.
                </div>
              </>
            ) : (
              <>
                <div className="text-xs uppercase tracking-[0.35em] text-[#8f97b3]">PRÓXIMAMENTE</div>
                <h3 className="mt-4 text-xl font-semibold text-white">Combo Netflix + Spotify</h3>
                <p className="mt-3 text-sm text-[#b8c0df]">Escríbenos por WhatsApp y te avisamos cuando abra el stock.</p>
                <div className="mt-6 rounded-2xl border border-[#2d3254] bg-white/5 p-4 text-sm text-[#c3caf8]">
                  Disponible muy pronto. Mantente atento a nuestras historias y WhatsApp.
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

export default CombosSection;
