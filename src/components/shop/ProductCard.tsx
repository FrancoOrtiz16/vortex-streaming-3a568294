import { useEffect, useState, type FC } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShoppingCart, ChevronDown, ChevronLeft, AlertTriangle, CircleCheck, Check } from 'lucide-react';
import { Product } from '@/hooks/useProducts';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import { useResponsive } from '@/hooks/useResponsive';
import { useOptimizedMotion, useWillChange } from '@/hooks/useOptimizedMotion';
import { toast } from 'sonner';
import { getDurationDaysFromLabel } from '@/lib/durationVariants';
import { getServiceSkin, formatUsdAndBs } from '@/lib/storeTheme';
import { supabase } from '@/integrations/supabase/client';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog';

interface ProductCardProps {
  product: Product;
  variants?: Product[];
  index: number;
}

const formatPrice = (value: number) => {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const getServiceStyles = (serviceName: string, explicitSkin?: string | null) => {
  return getServiceSkin(serviceName, explicitSkin);
};

type PlanModalStep = 'types' | 'variants' | 'added';

const ProductCard: FC<ProductCardProps> = ({ product, variants, index }) => {
  const { addItem } = useCart();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [selected, setSelected] = useState<Product>(product);
  const [isOutOfStock, setIsOutOfStock] = useState(false);
  const hasVariants = !!variants && variants.length > 1;

  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [planModalStep, setPlanModalStep] = useState<PlanModalStep>('types');
  const [activeAccountType, setActiveAccountType] = useState<string | null>(null);
  const [justAddedLabel, setJustAddedLabel] = useState('');

  const allHaveAccountType = hasVariants && variants!.every(v => !!v.account_type);
  const accountTypes = allHaveAccountType
    ? Array.from(new Set(variants!.map(v => v.account_type as string)))
    : [];
  const variantsForActiveType = activeAccountType
    ? variants!.filter(v => v.account_type === activeAccountType)
    : [];
  const useTierAxis = variantsForActiveType.length > 1 && variantsForActiveType.every(v => !!v.tier_name);

  const { isReseller, getPrice } = useResellerPrice();
  const { rate } = useCurrency();
  const cheapestPrice = allHaveAccountType
    ? Math.min(...variants!.map(v => getPrice(v.id, v.price)))
    : null;

  const displayPrice = getPrice(selected.id, selected.price);
  const priceText = formatPrice(displayPrice);
  const scale = (selected.image_scale ?? 100) / 100;
  const serviceName = selected.group_name || selected.name;
  const serviceStyles = getServiceStyles(serviceName, (selected as any).skin);

  useEffect(() => {
    let isMounted = true;

    const checkStock = async () => {
      try {
        // RPC público: solo devuelve nombre de servicio y perfiles disponibles
        // (la vista provider_stock contiene emails de proveedor y es solo-admin).
        const { data, error } = await supabase.rpc('get_public_stock' as any);

        if (!isMounted) return;

        if (error) {
          console.error('[ProductCard] Error loading stock:', error);
          setIsOutOfStock(false);
          return;
        }

        const normalizedServiceName = serviceName.toLowerCase();
        const providerStock = (data ?? []) as Array<{
          service_name?: string | null;
          profiles_available?: number | null;
        }>;

        const hasStock = providerStock.some((item) => {
          const stockName = (item.service_name ?? '').toLowerCase();
          const hasAvailableProfiles = (item.profiles_available ?? 0) > 0;
          return hasAvailableProfiles && (
            normalizedServiceName.includes(stockName) ||
            stockName.includes(normalizedServiceName)
          );
        });

        const hasAnyMatch = providerStock.some((item) => {
          const stockName = (item.service_name ?? '').toLowerCase();
          return (
            normalizedServiceName.includes(stockName) ||
            stockName.includes(normalizedServiceName)
          );
        });

        setIsOutOfStock(hasAnyMatch && !hasStock);
      } catch (err) {
        if (isMounted) {
          console.error('[ProductCard] Error checking stock:', err);
          setIsOutOfStock(false);
        }
      }
    };

    void checkStock();

    return () => {
      isMounted = false;
    };
  }, [serviceName]);

  const addVariantToCart = (variant: Product) => {
    const durationDays = getDurationDaysFromLabel(variant.plan_type);
    addItem({
      id: variant.id,
      name: variant.name,
      description: variant.description,
      price: getPrice(variant.id, variant.price),
      category: variant.category,
      image: variant.image,
      badge: variant.badge || undefined,
      duration_days: durationDays,
      cart_key: `${variant.id}-${durationDays}`,
    });
    toast.success(`${variant.name} añadido al carrito`);
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1400);
  };

  const closePlanModalAfterDelay = () => {
    setTimeout(() => {
      setPlanModalOpen(false);
      setPlanModalStep('types');
      setActiveAccountType(null);
    }, 950);
  };

  const handlePickFromModal = (variant: Product) => {
    setSelected(variant);
    const durationDays = getDurationDaysFromLabel(variant.plan_type);

    if (durationDays < 30) {
      // Duraciones cortas requieren confirmación explícita (comportamiento existente)
      setPlanModalOpen(false);
      setPlanModalStep('types');
      setActiveAccountType(null);
      setConfirmOpen(true);
      return;
    }

    addVariantToCart(variant);
    setJustAddedLabel(
      activeAccountType
        ? `${activeAccountType} · ${useTierAxis ? variant.tier_name : variant.plan_type}`
        : variant.name
    );
    setPlanModalStep('added');
    closePlanModalAfterDelay();
  };

  const handleSelectAccountType = (type: string) => {
    const forType = variants!.filter(v => v.account_type === type);
    if (forType.length === 1) {
      handlePickFromModal(forType[0]);
      return;
    }
    setActiveAccountType(type);
    setPlanModalStep('variants');
  };

  const handleOpenPlanModal = () => {
    setPlanModalStep('types');
    setActiveAccountType(null);
    setPlanModalOpen(true);
  };

  const handleAdd = () => {
    if (isOutOfStock) return;

    const durationDays = getDurationDaysFromLabel(selected.plan_type);

    if (durationDays < 30) {
      setConfirmOpen(true);
      return;
    }

    addVariantToCart(selected);
  };

  const handleConfirmContinue = () => {
    addVariantToCart(selected);
    setConfirmOpen(false);
  };

  const { shouldAnimateOnDevice } = useResponsive();
  const { getCardAnimation } = useOptimizedMotion();
  const willChangeProps = useWillChange(shouldAnimateOnDevice);
  const cardAnimationProps = getCardAnimation(index);

  return (
    <motion.div
      {...cardAnimationProps}
      layout={false}
      id={`product-card-${product.id}`}
      role="article"
      aria-labelledby={`product-title-${product.id}`}
      className="group relative overflow-hidden flex flex-col min-w-0 w-full h-full transition-all duration-150 hover:-translate-y-1"
      style={{
        background: serviceStyles.background,
        border: `1px solid ${serviceStyles.border}`,
        borderRadius: '20px',
        willChange: willChangeProps.style.willChange,
      }}
    >
      {selected.badge && (
        <span className="absolute top-2 right-2 sm:top-3 sm:right-3 z-10 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-[0.625rem] sm:text-[10px] font-semibold uppercase tracking-[0.28em] text-white/90" style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.08)' }}>
          {selected.badge}
        </span>
      )}

      {isOutOfStock && (
        <span className="absolute left-2 top-2 z-10 rounded-full bg-slate-500/80 px-2 py-1 text-[0.625rem] font-semibold uppercase tracking-[0.18em] text-slate-100 sm:left-3 sm:top-3">
          Agotado
        </span>
      )}

      <div className="px-3 sm:px-4 md:px-5 pb-3 sm:pb-4 md:pb-5 flex flex-col flex-1">
        <div className="flex items-center gap-1.5 md:gap-2.5 px-2.5 md:px-4 pt-2.5 md:pt-4">
          <span
            className="flex items-center justify-center flex-shrink-0 overflow-hidden w-6 h-6 md:w-[38px] md:h-[38px] rounded-[7px] md:rounded-[11px]"
            style={{
              background: 'rgba(255,255,255,0.08)',
              border: `1px solid ${serviceStyles.border}`,
            }}
          >
            <img
              src={selected.image}
              alt={selected.name}
              className="w-full h-full object-contain"
              style={{ padding: '4px' }}
              loading="lazy"
            />
          </span>
          <span className="min-w-0 text-left">
            <h3 id={`product-title-${product.id}`} className="font-display font-bold text-[11px] md:text-[14.5px] text-white leading-[1.15] line-clamp-2 tracking-[-0.02em]">
              {allHaveAccountType ? (product.group_name || product.name) : selected.name}
            </h3>
            <p className="mt-0.5 text-[9px] uppercase tracking-[0.28em]" style={{ color: 'rgba(255,255,255,0.45)' }}>
              {allHaveAccountType ? 'Elegí un tipo de cuenta' : 'Premium Mensual'}
            </p>
          </span>
        </div>

        {allHaveAccountType && (
          <div className="flex flex-col gap-1 md:gap-1.5 px-2.5 md:px-4 mt-2 md:mt-2.5">
            {accountTypes.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => handleSelectAccountType(type)}
                className="text-center rounded-[9px] text-[9px] md:text-[10px] font-semibold py-1.5 md:py-2 px-1 leading-tight transition-colors duration-150 hover:opacity-90"
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: `1px solid ${serviceStyles.border}`,
                  color: 'rgba(255,255,255,0.85)',
                }}
              >
                {type}
              </button>
            ))}
          </div>
        )}

        {!allHaveAccountType && hasVariants && (
          <div className="flex gap-1 md:gap-1.5 px-2.5 md:px-4 mt-2 md:mt-2.5">
            {variants!.map((v) => {
              const isActive = v.id === selected.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelected(v)}
                  className="flex-1 text-center rounded-[9px] text-[9px] md:text-[10px] font-semibold py-1.5 md:py-2 px-1 leading-tight transition-colors duration-150"
                  style={{
                    background: isActive ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)',
                    border: isActive ? '1px solid rgba(255,255,255,0.28)' : `1px solid ${serviceStyles.border}`,
                    color: isActive ? '#ffffff' : 'rgba(255,255,255,0.7)',
                  }}
                >
                  {v.plan_type || v.name}
                </button>
              );
            })}
          </div>
        )}

        {!allHaveAccountType && !hasVariants && selected.plan_type && (
          <p className="text-[0.625rem] sm:text-xs text-[hsl(var(--foreground)/0.6)] mb-2 sm:mb-4">{selected.plan_type}</p>
        )}

        <p className="text-[10px] md:text-[12px] leading-[1.5] px-2.5 md:px-4 mt-2 md:mt-3 flex-1" style={{ color: 'rgba(255,255,255,0.55)' }}>
          {selected.description}
        </p>

        <div className="flex items-end justify-between gap-1.5 md:gap-2 px-2.5 md:px-4 pb-2.5 md:pb-3.5 pt-2 md:pt-3">
          <div className="flex min-w-0 flex-col">
            {allHaveAccountType ? (
              <div className="flex flex-col">
                <span className="text-[9px] uppercase tracking-[0.28em]" style={{ color: 'rgba(255,255,255,0.45)' }}>
                  Desde
                </span>
                <span className="font-display font-bold text-[14px] md:text-[20px] leading-[1.1] tracking-[-0.02em]" style={{ color: serviceStyles.accent }}>
                  {formatPrice(cheapestPrice!)}
                </span>
              </div>
            ) : (
              <span className="font-display font-bold text-[14px] md:text-[21px] leading-tight block" style={{ color: serviceStyles.accent }}>
                {priceText}
              </span>
            )}

            {typeof rate === 'number' && rate > 0 && (
              <span className="text-[6.5px] md:text-[9px]" style={{ color: 'rgba(255,255,255,0.45)' }}>
                {((allHaveAccountType ? cheapestPrice! : displayPrice) * rate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.
              </span>
            )}

            {isReseller && !allHaveAccountType && displayPrice !== selected.price && (
              <span style={{ fontSize: '8px', color: '#a855f7', fontWeight: 500 }}>RESELLER</span>
            )}
          </div>

          <button
            onClick={allHaveAccountType ? handleOpenPlanModal : handleAdd}
            disabled={!allHaveAccountType && isOutOfStock}
            aria-label={allHaveAccountType ? 'Ver planes' : (isOutOfStock ? 'Producto agotado' : `Añadir ${selected.name} al carrito`)}
            aria-disabled={!allHaveAccountType && isOutOfStock}
            title={allHaveAccountType ? 'Ver planes disponibles' : (isOutOfStock ? 'Agotado' : 'Añadir al carrito')}
            className="flex-shrink-0 inline-flex h-[26px] md:h-9 items-center gap-[6px] md:gap-2 rounded-[11px] px-3 md:px-3.5 text-[9px] md:text-[11px] font-semibold whitespace-nowrap transition-colors duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(210_100%_55%)]"
            style={{
              background: (!allHaveAccountType && isOutOfStock)
                ? 'rgba(100,116,139,0.15)'
                : justAdded
                  ? 'rgba(34,197,94,0.18)'
                  : 'rgba(255,255,255,0.1)',
              border: (!allHaveAccountType && isOutOfStock)
                ? '1px solid rgba(148,163,184,0.25)'
                : justAdded
                  ? '1px solid rgba(34,197,94,0.4)'
                  : '1px solid rgba(255,255,255,0.22)',
              color: (!allHaveAccountType && isOutOfStock) ? '#cbd5e1' : justAdded ? '#5ee29a' : '#ffffff',
            }}
          >
            {justAdded && !allHaveAccountType && !isOutOfStock ? (
              <Check className="w-2.5 h-2.5 md:w-3.5 md:h-3.5" strokeWidth={2} />
            ) : (
              <ShoppingCart className="w-2.5 h-2.5 md:w-3.5 md:h-3.5" strokeWidth={2} style={{ color: 'currentColor', opacity: 0.75 }} />
            )}
            <span>
              {allHaveAccountType
                ? 'Ver planes'
                : isOutOfStock
                  ? 'Agotado'
                  : justAdded
                    ? 'Añadido'
                    : 'Añadir'}
            </span>
          </button>
        </div>

        {allHaveAccountType && (
          <Dialog
            open={planModalOpen}
            onOpenChange={(open) => {
              setPlanModalOpen(open);
              if (!open) {
                setPlanModalStep('types');
                setActiveAccountType(null);
              }
            }}
          >
            <DialogContent className="glass border-border sm:rounded-2xl max-w-sm" style={{ background: '#0d0d1a', color: '#fff' }}>
              <DialogHeader>
                <div className="flex items-center gap-2">
                  {planModalStep === 'variants' && (
                    <button
                      type="button"
                      onClick={() => { setPlanModalStep('types'); setActiveAccountType(null); }}
                      className="text-slate-400 hover:text-white transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  )}
                  <DialogTitle className="font-display">
                    {planModalStep === 'variants'
                      ? activeAccountType
                      : planModalStep === 'added'
                        ? 'Listo'
                        : (product.group_name || product.name)}
                  </DialogTitle>
                </div>
                {planModalStep !== 'added' && (
                  <DialogDescription className="text-sm text-[hsl(var(--foreground)/0.7)]">
                    {planModalStep === 'variants'
                      ? (useTierAxis ? 'Elegí el nivel del plan' : 'Elegí la duración')
                      : 'Elegí el tipo de cuenta'}
                  </DialogDescription>
                )}
              </DialogHeader>

              <AnimatePresence mode="wait">
                {planModalStep === 'types' && (
                  <motion.div
                    key="types"
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 8 }}
                    transition={{ duration: 0.15 }}
                    className="flex flex-col gap-2 mt-2"
                  >
                    {accountTypes.map((type) => {
                      const cheapestForType = Math.min(
                        ...variants!.filter(v => v.account_type === type).map(v => getPrice(v.id, v.price))
                      );
                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={() => handleSelectAccountType(type)}
                          className="w-full rounded-xl border border-primary/20 bg-primary/10 px-4 py-3 text-sm font-medium text-left text-white hover:bg-primary/20 transition-colors flex items-center justify-between"
                        >
                          <span>{type}</span>
                          <span style={{ color: serviceStyles.accent }}>Desde {formatPrice(cheapestForType)}</span>
                        </button>
                      );
                    })}
                  </motion.div>
                )}

                {planModalStep === 'variants' && (
                  <motion.div
                    key="variants"
                    initial={{ opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -8 }}
                    transition={{ duration: 0.15 }}
                    className="flex flex-col gap-2 mt-2"
                  >
                    {variantsForActiveType.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => handlePickFromModal(v)}
                        className="w-full rounded-xl border border-primary/20 bg-primary/10 px-4 py-3 text-sm font-medium text-left text-white hover:bg-primary/20 transition-colors flex items-center justify-between"
                      >
                        <span>{useTierAxis ? v.tier_name : v.plan_type}</span>
                        <span style={{ color: serviceStyles.accent }}>{formatPrice(getPrice(v.id, v.price))}</span>
                      </button>
                    ))}
                  </motion.div>
                )}

                {planModalStep === 'added' && (
                  <motion.div
                    key="added"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="flex flex-col items-center justify-center py-8 gap-3"
                  >
                    <motion.div
                      initial={{ scale: 0.3, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 260, damping: 12 }}
                    >
                      <CircleCheck className="w-11 h-11 text-emerald-400" />
                    </motion.div>
                    <p className="text-sm font-medium text-white">{justAddedLabel}</p>
                    <p className="text-xs text-slate-400">Añadido al carrito</p>
                  </motion.div>
                )}
              </AnimatePresence>

              <DialogClose />
            </DialogContent>
          </Dialog>
        )}

        <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <DialogContent className="glass border-border sm:rounded-2xl max-w-md" style={{ background: '#0d0d1a', color: '#fff' }}>
            <DialogHeader>
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-400" />
                <DialogTitle className="font-display">Confirma tu compra</DialogTitle>
              </div>
            </DialogHeader>

            <div className="mt-3 text-sm">
              <div className="flex items-center justify-between">
                <div className="font-semibold">{selected.name}</div>
                <span style={{ background: '#f59e0b', color: '#0d0d0d' }} className="px-2 py-0.5 rounded-full text-xs font-medium">{getDurationDaysFromLabel(selected.plan_type)} días</span>
              </div>

              <div className="mt-3 p-3 rounded" style={{ background: '#92400e', color: '#fff' }}>
                Estás adquiriendo {selected.name} por {getDurationDaysFromLabel(selected.plan_type)} días de servicio, no por 1 mes completo. ¿Estás de acuerdo?
              </div>
            </div>

            <DialogFooter>
              <div className="flex gap-2 w-full">
                <button onClick={handleConfirmContinue} className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-md py-2 font-semibold">Sí, continuar</button>
                <button onClick={() => { setConfirmOpen(false); setTutorialOpen(true); }} className="flex-1 border border-slate-400 text-slate-200 bg-transparent rounded-md py-2 font-semibold">No, cambiar duración</button>
              </div>
            </DialogFooter>
            <DialogClose />
          </DialogContent>
        </Dialog>

        <Dialog open={tutorialOpen} onOpenChange={setTutorialOpen}>
          <DialogContent
            className="glass border-border sm:rounded-2xl mx-auto max-w-[320px] sm:max-w-lg px-4 sm:px-6"
            style={{ background: '#0d0d1a', color: '#fff' }}
          >
            <DialogHeader>
              <DialogTitle className="font-display">Cómo cambiar la duración</DialogTitle>
              <DialogDescription className="text-sm text-[hsl(var(--foreground)/0.7)]">Sigue estos 3 pasos rápidos</DialogDescription>
            </DialogHeader>

            <div className="mt-4 space-y-4 text-sm">
              <div>
                <div className="font-semibold mb-2">Paso 1: Busca el selector en la tarjeta</div>
                <div className="w-full max-w-xs bg-[#071029] border border-slate-700 rounded-lg p-3">
                  <div className="flex items-center justify-between text-white">
                    <div>15 días — {formatPrice(getPrice(selected.id, selected.price))}</div>
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  </div>
                </div>
              </div>

              <div>
                <div className="font-semibold mb-2">Paso 2: Selecciona 1 Mes</div>
                <div className="w-full max-w-xs bg-[#071029] border border-slate-700 rounded-lg p-3">
                  <div className="flex flex-col">
                    <div className="text-slate-400 text-sm">15 días — {formatPrice(getPrice(selected.id, selected.price))}</div>
                    <div className="mt-2 bg-blue-600 text-white px-2 py-1 rounded-md font-medium">1 Mes — {formatPrice(getPrice(selected.id, selected.price))}</div>
                  </div>
                </div>
              </div>

              <div>
                <div className="font-semibold mb-2">Paso 3: Añade al carrito</div>
                <div className="w-full max-w-xs">
                  <button className="w-full bg-emerald-600 text-white py-2 rounded-md font-semibold">Añadir al carrito</button>
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button onClick={() => setTutorialOpen(false)} className="px-4 py-2 rounded-md bg-slate-700 text-white">Entendido</button>
            </div>
            <DialogClose />
          </DialogContent>
        </Dialog>
      </div>
    </motion.div>
  );
};

export default ProductCard;
