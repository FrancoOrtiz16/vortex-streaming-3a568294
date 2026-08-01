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
import { getServiceSkin } from '@/lib/storeTheme';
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

const formatPrice = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const hasRealImage = (src?: string | null) =>
  !!src && src.trim() !== '' && !src.includes('placeholder');

type PlanModalStep = 'types' | 'variants' | 'added';

const ProductCard: FC<ProductCardProps> = ({ product, variants, index }) => {
  const { addItem } = useCart();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [selected, setSelected] = useState<Product>(product);
  const [isOutOfStock, setIsOutOfStock] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const hasVariants = !!variants && variants.length > 1;

  const [planModalOpen, setPlanModalOpen] = useState(false);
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
  const serviceName = selected.group_name || selected.name;
  const skin = getServiceSkin(serviceName, (selected as any).skin);
  const shownPrice = allHaveAccountType ? cheapestPrice! : displayPrice;
  const title = allHaveAccountType ? (product.group_name || product.name) : selected.name;
  const showImage = hasRealImage(selected.image) && !imageFailed;
  const initial = (title || 'S').trim().charAt(0).toUpperCase();

  useEffect(() => {
    let isMounted = true;

    const checkStock = async () => {
      try {
        const { data, error } = await supabase
          .from('provider_stock' as any)
          .select('service_name, profiles_available');

        if (!isMounted) return;

        if (error) {
          console.error('[ProductCard] Error loading provider_stock:', error);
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
            normalizedServiceName.includes(stockName) || stockName.includes(normalizedServiceName)
          );
        });

        const hasAnyMatch = providerStock.some((item) => {
          const stockName = (item.service_name ?? '').toLowerCase();
          return normalizedServiceName.includes(stockName) || stockName.includes(normalizedServiceName);
        });

        setIsOutOfStock(hasAnyMatch && !hasStock);
      } catch (err) {
        if (isMounted) {
          console.error('[ProductCard] Error checking provider_stock:', err);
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
  };

  const flashAdded = () => {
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
    flashAdded();
  };

  const handleConfirmContinue = () => {
    addVariantToCart(selected);
    setConfirmOpen(false);
    flashAdded();
  };

  const { shouldAnimateOnDevice } = useResponsive();
  const { getCardAnimation } = useOptimizedMotion();
  const willChangeProps = useWillChange(shouldAnimateOnDevice);
  const cardAnimationProps = getCardAnimation(index);

  const addDisabled = !allHaveAccountType && isOutOfStock;
  const hasBadge = !!selected.badge;

  return (
    <motion.div
      {...cardAnimationProps}
      layout={false}
      id={`product-card-${product.id}`}
      role="article"
      aria-labelledby={`product-title-${product.id}`}
      className="group relative flex h-full w-full min-w-0 flex-col overflow-hidden rounded-[16px] transition-colors duration-150"
      style={{
        background: skin.background,
        border: `1px solid ${skin.border}`,
        willChange: willChangeProps.style.willChange,
      }}
    >
      {hasBadge && (
        <span
          className="absolute right-2.5 top-2.5 z-10 rounded-full px-2 py-[3px] text-[9px] font-bold uppercase leading-none tracking-[0.16em] text-white"
          style={{ background: 'linear-gradient(135deg, hsl(210 100% 55%), hsl(210 100% 65%))' }}
        >
          {selected.badge}
        </span>
      )}

      {isOutOfStock && (
        <span className="absolute left-2.5 top-2.5 z-10 rounded-full bg-slate-500/80 px-2 py-[3px] text-[9px] font-bold uppercase leading-none tracking-[0.16em] text-slate-100">
          Agotado
        </span>
      )}

      <div className={`flex items-start gap-2.5 px-3.5 pt-3.5 sm:px-4 sm:pt-4 ${hasBadge ? 'pr-[74px]' : ''}`}>
        <span
          className="flex h-[34px] w-[34px] flex-shrink-0 items-center justify-center overflow-hidden rounded-[10px] sm:h-[38px] sm:w-[38px] sm:rounded-[11px]"
          style={{ background: 'rgba(255,255,255,0.08)', border: `1px solid ${skin.border}` }}
        >
          {showImage ? (
            <img
              src={selected.image}
              alt=""
              className="h-full w-full object-contain p-1"
              loading="lazy"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <span className="font-display text-[15px] font-bold" style={{ color: skin.accent }}>
              {initial}
            </span>
          )}
        </span>
        <span className="min-w-0 text-left">
          <h3
            id={`product-title-${product.id}`}
            className="line-clamp-2 font-display text-[13px] font-bold leading-[1.25] tracking-[-0.02em] text-white sm:text-[14.5px]"
          >
            {title}
          </h3>
          <p className="mt-[3px] truncate text-[9.5px] uppercase tracking-[0.2em]" style={{ color: 'var(--text-subtle)' }}>
            {allHaveAccountType ? `${accountTypes.length} planes` : (selected.plan_type || 'Premium mensual')}
          </p>
        </span>
      </div>

      <p className="mx-3.5 mt-2.5 flex-1 text-[11.5px] leading-[1.5] sm:mx-4 sm:mt-3 sm:text-[12.5px]" style={{ color: 'rgba(255,255,255,0.55)' }}>
        {selected.description}
      </p>

      {!allHaveAccountType && hasVariants && (
        <div className="mx-3.5 mt-2.5 flex gap-1.5 sm:mx-4 sm:mt-3">
          {variants!.map((v) => {
            const isActive = v.id === selected.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setSelected(v)}
                aria-pressed={isActive}
                className="vx-focus min-w-0 flex-1 truncate rounded-[10px] px-1.5 py-[7px] text-[10.5px] font-medium leading-tight transition-colors duration-150 sm:text-[11px]"
                style={{
                  background: isActive ? 'rgba(255,255,255,0.1)' : 'var(--surface-3)',
                  border: isActive ? '1px solid rgba(255,255,255,0.28)' : '1px solid var(--hairline)',
                  color: isActive ? '#ffffff' : 'rgba(255,255,255,0.7)',
                }}
              >
                {v.plan_type || v.name}
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-end justify-between gap-2 px-3.5 pb-3.5 pt-3 sm:flex-nowrap sm:gap-2.5 sm:px-4 sm:pb-4 sm:pt-3.5">
        <div className="flex min-w-0 flex-col">
          {allHaveAccountType && (
            <span className="text-[9.5px] uppercase tracking-[0.2em]" style={{ color: 'var(--text-subtle)' }}>
              Desde
            </span>
          )}
          <span
            className="block font-display text-[19px] font-bold leading-[1.15] tracking-[-0.02em] sm:text-[23px]"
            style={{ color: skin.accent }}
          >
            {formatPrice(shownPrice)}
          </span>

          {typeof rate === 'number' && rate > 0 && (
            <span className="text-[10px] sm:text-[10.5px]" style={{ color: 'var(--text-subtle)' }}>
              {(shownPrice * rate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.
            </span>
          )}

          {isReseller && !allHaveAccountType && displayPrice !== selected.price && (
            <span className="text-[9px] font-semibold uppercase tracking-[0.2em]" style={{ color: '#a855f7' }}>
              Reseller
            </span>
          )}
        </div>

        <button
          onClick={allHaveAccountType ? handleOpenPlanModal : handleAdd}
          disabled={addDisabled}
          aria-label={
            allHaveAccountType ? 'Ver planes' : isOutOfStock ? 'Producto agotado' : `Añadir ${selected.name} al carrito`
          }
          className="vx-focus inline-flex h-8 flex-shrink-0 items-center gap-[6px] whitespace-nowrap rounded-[11px] px-3 text-[11px] font-semibold transition-colors duration-150 sm:h-9 sm:gap-[7px] sm:px-3.5 sm:text-[12px]"
          style={
            addDisabled
              ? { background: 'rgba(100,116,139,0.15)', border: '1px solid rgba(148,163,184,0.25)', color: '#cbd5e1' }
              : justAdded
                ? { background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.4)', color: '#5ee29a' }
                : { background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.22)', color: '#ffffff' }
          }
        >
          {justAdded && !addDisabled ? <Check className="h-3.5 w-3.5" /> : <ShoppingCart className="h-3.5 w-3.5" />}
          <span>{allHaveAccountType ? 'Ver planes' : isOutOfStock ? 'Agotado' : justAdded ? 'Añadido' : 'Añadir'}</span>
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
          <DialogContent className="glass border-border max-w-sm sm:rounded-2xl" style={{ background: '#0d0d1a', color: '#fff' }}>
            <DialogHeader>
              <div className="flex items-center gap-2">
                {planModalStep === 'variants' && (
                  <button
                    type="button"
                    onClick={() => { setPlanModalStep('types'); setActiveAccountType(null); }}
                    className="text-slate-400 transition-colors hover:text-white"
                    aria-label="Volver"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                )}
                <DialogTitle className="font-display">
                  {planModalStep === 'variants'
                    ? activeAccountType
                    : planModalStep === 'added'
                      ? 'Listo'
                      : title}
                </DialogTitle>
              </div>
              {planModalStep !== 'added' && (
                <DialogDescription className="text-sm text-[hsl(var(--foreground)/0.7)]">
                  {planModalStep === 'variants'
                    ? (useTierAxis ? 'Elige el nivel del plan' : 'Elige la duración')
                    : 'Elige el tipo de cuenta'}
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
                  className="mt-2 flex flex-col gap-2"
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
                        className="flex w-full items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/10 px-4 py-3 text-left text-sm font-medium text-white transition-colors hover:bg-primary/20"
                      >
                        <span className="min-w-0 truncate">{type}</span>
                        <span className="flex-shrink-0" style={{ color: skin.accent }}>Desde {formatPrice(cheapestForType)}</span>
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
                  className="mt-2 flex flex-col gap-2"
                >
                  {variantsForActiveType.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handlePickFromModal(v)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/10 px-4 py-3 text-left text-sm font-medium text-white transition-colors hover:bg-primary/20"
                    >
                      <span className="min-w-0 truncate">{useTierAxis ? v.tier_name : v.plan_type}</span>
                      <span className="flex-shrink-0" style={{ color: skin.accent }}>{formatPrice(getPrice(v.id, v.price))}</span>
                    </button>
                  ))}
                </motion.div>
              )}

              {planModalStep === 'added' && (
                <motion.div
                  key="added"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex flex-col items-center justify-center gap-3 py-8"
                >
                  <motion.div
                    initial={{ scale: 0.3, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 12 }}
                  >
                    <CircleCheck className="h-11 w-11 text-emerald-400" />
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
        <DialogContent className="glass border-border max-w-md sm:rounded-2xl" style={{ background: '#0d0d1a', color: '#fff' }}>
          <DialogHeader>
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-400" />
              <DialogTitle className="font-display">Confirma tu compra</DialogTitle>
            </div>
          </DialogHeader>

          <div className="mt-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 truncate font-semibold">{selected.name}</div>
              <span className="flex-shrink-0 rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: '#f59e0b', color: '#0d0d0d' }}>
                {getDurationDaysFromLabel(selected.plan_type)} días
              </span>
            </div>

            <div className="mt-3 rounded-[10px] p-3" style={{ background: '#92400e', color: '#fff' }}>
              Estás adquiriendo {selected.name} por {getDurationDaysFromLabel(selected.plan_type)} días de servicio, no por 1 mes completo. ¿Estás de acuerdo?
            </div>
          </div>

          <DialogFooter>
            <div className="flex w-full flex-col gap-2 sm:flex-row">
              <button onClick={handleConfirmContinue} className="flex-1 rounded-[10px] bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500">Sí, continuar</button>
              <button onClick={() => { setConfirmOpen(false); setTutorialOpen(true); }} className="flex-1 rounded-[10px] border border-slate-400 bg-transparent py-2 font-semibold text-slate-200">No, cambiar duración</button>
            </div>
          </DialogFooter>
          <DialogClose />
        </DialogContent>
      </Dialog>

      <Dialog open={tutorialOpen} onOpenChange={setTutorialOpen}>
        <DialogContent className="glass border-border mx-auto max-w-[320px] px-4 sm:max-w-lg sm:rounded-2xl sm:px-6" style={{ background: '#0d0d1a', color: '#fff' }}>
          <DialogHeader>
            <DialogTitle className="font-display">Cómo cambiar la duración</DialogTitle>
            <DialogDescription className="text-sm text-[hsl(var(--foreground)/0.7)]">Sigue estos 3 pasos rápidos</DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-4 text-sm">
            <div>
              <div className="mb-2 font-semibold">Paso 1: Busca el selector en la tarjeta</div>
              <div className="w-full max-w-xs rounded-lg border border-slate-700 bg-[#071029] p-3">
                <div className="flex items-center justify-between text-white">
                  <div>15 días — {formatPrice(getPrice(selected.id, selected.price))}</div>
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 font-semibold">Paso 2: Selecciona 1 Mes</div>
              <div className="w-full max-w-xs rounded-lg border border-slate-700 bg-[#071029] p-3">
                <div className="flex flex-col">
                  <div className="text-sm text-slate-400">15 días — {formatPrice(getPrice(selected.id, selected.price))}</div>
                  <div className="mt-2 rounded-md bg-blue-600 px-2 py-1 font-medium text-white">1 Mes — {formatPrice(getPrice(selected.id, selected.price))}</div>
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 font-semibold">Paso 3: Añade al carrito</div>
              <div className="w-full max-w-xs">
                <button className="w-full rounded-md bg-emerald-600 py-2 font-semibold text-white">Añadir al carrito</button>
              </div>
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button onClick={() => setTutorialOpen(false)} className="rounded-md bg-slate-700 px-4 py-2 text-white">Entendido</button>
          </div>
          <DialogClose />
        </DialogContent>
      </Dialog>
    </motion.div>
  );
};

export default ProductCard;
