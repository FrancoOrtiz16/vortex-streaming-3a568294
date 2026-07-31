import { useEffect, useState, type ChangeEvent, type FC } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShoppingCart, ChevronDown, ChevronLeft, AlertTriangle, CircleCheck } from 'lucide-react';
import { Product } from '@/hooks/useProducts';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useCart } from '@/hooks/useCart';
import { useResponsive } from '@/hooks/useResponsive';
import { useOptimizedMotion, useWillChange } from '@/hooks/useOptimizedMotion';
import { toast } from 'sonner';
import { getDurationDaysFromLabel } from '@/lib/durationVariants';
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

const getServiceStyles = (serviceName: string) => {
  const key = serviceName.toLowerCase();

  if (key.includes('netflix')) {
    return {
      background: 'linear-gradient(135deg, #1a0000 0%, #2d0000 50%, #1a0000 100%)',
      accent: '#e50914',
      border: 'rgba(229,9,20,0.3)',
    };
  }
  if (key.includes('disney')) {
    return {
      background: 'linear-gradient(135deg, #000b2e 0%, #001a6e 50%, #000b2e 100%)',
      accent: '#0063e5',
      border: 'rgba(0,99,229,0.3)',
    };
  }
  if (key.includes('max')) {
    return {
      background: 'linear-gradient(135deg, #0a0018 0%, #1a0045 50%, #0a0018 100%)',
      accent: '#5822b4',
      border: 'rgba(88,34,180,0.3)',
    };
  }
  if (key.includes('paramount')) {
    return {
      background: 'linear-gradient(135deg, #000d1a 0%, #00224d 50%, #000d1a 100%)',
      accent: '#0066cc',
      border: 'rgba(0,102,204,0.3)',
    };
  }
  if (key.includes('spotify')) {
    return {
      background: 'linear-gradient(135deg, #001a09 0%, #003314 50%, #001a09 100%)',
      accent: '#1db954',
      border: 'rgba(29,185,84,0.3)',
    };
  }
  if (key.includes('amazon') || key.includes('prime')) {
    return {
      background: 'linear-gradient(135deg, #001020 0%, #002040 50%, #001020 100%)',
      accent: '#00a8e0',
      border: 'rgba(0,168,224,0.3)',
    };
  }
  if (key.includes('crunchyroll')) {
    return {
      background: 'linear-gradient(135deg, #1a0800 0%, #3d1500 50%, #1a0800 100%)',
      accent: '#f47521',
      border: 'rgba(244,117,33,0.3)',
    };
  }
  if (key.includes('free fire')) {
    return {
      background: 'linear-gradient(135deg, #1a0a00 0%, #3d1f00 50%, #1a0a00 100%)',
      accent: '#ff6600',
      border: 'rgba(255,102,0,0.3)',
    };
  }
  if (key.includes('mobile legends')) {
    return {
      background: 'linear-gradient(135deg, #1a0000 0%, #400000 50%, #1a0000 100%)',
      accent: '#cc0000',
      border: 'rgba(204,0,0,0.3)',
    };
  }
  if (key.includes('roblox')) {
    return {
      background: 'linear-gradient(135deg, #0d0d0d 0%, #1a1a1a 50%, #0d0d0d 100%)',
      accent: '#ff0000',
      border: 'rgba(255,0,0,0.3)',
    };
  }
  if (key.includes('pubg')) {
    return {
      background: 'linear-gradient(135deg, #0d0d00 0%, #1a1a00 50%, #0d0d00 100%)',
      accent: '#f5c518',
      border: 'rgba(245,197,24,0.3)',
    };
  }
  if (key.includes('fortnite')) {
    return {
      background: 'linear-gradient(135deg, #000d1a 0%, #001433 50%, #000d1a 100%)',
      accent: '#00d4ff',
      border: 'rgba(0,212,255,0.3)',
    };
  }

  return {
    background: 'linear-gradient(135deg, #07070f 0%, #0d0d1a 50%, #07070f 100%)',
    accent: '#1a6fff',
    border: 'rgba(26,111,255,0.3)',
  };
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
  const cheapestPrice = allHaveAccountType
    ? Math.min(...variants!.map(v => getPrice(v.id, v.price)))
    : null;

  const displayPrice = getPrice(selected.id, selected.price);
  const priceText = formatPrice(displayPrice);
  const scale = (selected.image_scale ?? 100) / 100;
  const serviceName = selected.group_name || selected.name;
  const serviceStyles = getServiceStyles(serviceName);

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

  const handleVariantChange = (e: ChangeEvent<HTMLSelectElement>) => {
    const found = variants?.find(v => v.id === e.target.value);
    if (found) {
      setSelected(found);
    }
  };

  const { shouldAnimateOnDevice } = useResponsive();
  const { getCardAnimation } = useOptimizedMotion();
  const willChangeProps = useWillChange(shouldAnimateOnDevice);
  const cardAnimationProps = getCardAnimation(index);

  return (
    <motion.div
      {...cardAnimationProps}
      layout={false}
      className="group relative rounded-2xl overflow-hidden flex flex-col min-w-0 w-full transition-shadow duration-300"
      style={{
        background: serviceStyles.background,
        border: `1px solid ${serviceStyles.border}`,
        willChange: willChangeProps.style.willChange,
      }}
    >
      {selected.badge && (
        <span className="absolute top-2 right-2 sm:top-3 sm:right-3 z-10 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-[0.625rem] sm:text-[10px] font-bold uppercase tracking-wider gradient-neon text-primary-foreground">
          {selected.badge}
        </span>
      )}

      {isOutOfStock && (
        <span className="absolute left-2 top-2 z-10 rounded-full bg-slate-500/80 px-2 py-1 text-[0.625rem] font-semibold uppercase tracking-[0.18em] text-slate-100 sm:left-3 sm:top-3">
          Agotado
        </span>
      )}

      <div className="relative flex items-center justify-center h-24 sm:h-32 md:h-40 p-3 sm:p-4 md:p-6 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-transparent to-transparent" />
        <img
          src={selected.image}
          alt={selected.name}
          className="w-full h-auto object-contain will-change-transform"
          style={{
            maxHeight: 'clamp(5rem, 12vw, 9rem)',
            maxWidth: '100%',
            transform: `scale(${scale})`,
          }}
          loading="lazy"
        />
      </div>

      <div className="px-3 sm:px-4 md:px-5 pb-3 sm:pb-4 md:pb-5 flex flex-col flex-1">
        <div className="flex items-center gap-2.5 px-4 pt-4">
          <span
            className="flex items-center justify-center flex-shrink-0 overflow-hidden"
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '11px',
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
            <h3 className="font-display font-bold text-[14.5px] text-white leading-tight line-clamp-1">
              {allHaveAccountType ? (product.group_name || product.name) : selected.name}
            </h3>
            <p className="text-[9.5px] uppercase tracking-[0.2em] mt-0.5" style={{ color: 'rgba(255,255,255,0.45)' }}>
              {allHaveAccountType ? 'Elegí un tipo de cuenta' : 'Premium Mensual'}
            </p>
          </span>
        </div>

        {allHaveAccountType && (
          <div className="flex-1 flex flex-col justify-center gap-1.5 mb-2 sm:mb-4 w-full max-w-[240px] mx-auto">
            {accountTypes.map((type) => {
              const variantsOfType = variants!.filter(v => v.account_type === type);
              const cheapestOfType = Math.min(...variantsOfType.map(v => getPrice(v.id, v.price)));
              const hasMultiple = variantsOfType.length > 1;
              return (
                <div
                  key={type}
                  className="flex items-center justify-between"
                  style={{
                    borderRadius: '10px',
                    border: `1px solid ${serviceStyles.border}`,
                    backgroundColor: 'rgba(255,255,255,0.03)',
                    padding: '7px 10px',
                  }}
                >
                  <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.85)' }}>{type}</span>
                  <span className="text-[11px] font-semibold" style={{ color: serviceStyles.accent }}>
                    {hasMultiple ? `Desde ${formatPrice(cheapestOfType)}` : formatPrice(cheapestOfType)}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {!allHaveAccountType && hasVariants && (
          <div className="relative mb-2 sm:mb-4 mx-auto w-full max-w-[260px]">
            <select
              value={selected.id}
              onChange={handleVariantChange}
              className="w-full appearance-none rounded-xl sm:rounded-2xl border border-primary/20 bg-primary/10 px-2.5 sm:px-3 py-1.5 sm:py-2 pr-7 sm:pr-8 text-[0.6875rem] sm:text-sm font-medium text-white outline-none transition-all duration-300 focus:border-primary focus:ring-2 focus:ring-primary/20 text-center"
            >
              {variants!.map(v => (
                <option key={v.id} value={v.id} className="bg-[#040617] text-white">
                  {v.plan_type || v.name} — {formatPrice(getPrice(v.id, v.price))}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 sm:right-3 top-1/2 h-3.5 sm:h-4 w-3.5 sm:w-4 -translate-y-1/2 text-slate-400" />
          </div>
        )}

        {!allHaveAccountType && !hasVariants && selected.plan_type && (
          <p className="text-[0.625rem] sm:text-xs text-[hsl(var(--foreground)/0.6)] mb-2 sm:mb-4">{selected.plan_type}</p>
        )}

        {!allHaveAccountType && (
          <p className="text-[12.5px] leading-[1.5] px-4 mt-3" style={{ color: 'rgba(255,255,255,0.55)' }}>
            {selected.description}
          </p>
        )}

        <div className="flex items-end justify-between gap-2.5 px-4 pb-4 pt-3.5">
          <div className="flex min-w-0 flex-col">
            {allHaveAccountType ? (
              <div className="flex flex-col">
                <span className="text-[0.625rem] sm:text-xs uppercase tracking-widest text-[hsl(var(--foreground)/0.5)]">
                  Desde
                </span>
                <span className="font-display font-bold text-[23px]" style={{ color: serviceStyles.accent }}>
                  {formatPrice(cheapestPrice!)}
                </span>
              </div>
            ) : (
              <div className="font-display font-bold text-[23px]">
                <span style={{ color: serviceStyles.accent }}>{priceText}</span>
              </div>
            )}

            {isReseller && !allHaveAccountType && displayPrice !== selected.price && (
              <span style={{fontSize:'10px', color:'#a855f7', fontWeight:500}}>PRECIO RESELLER</span>
            )}
          </div>

          <button
            onClick={allHaveAccountType ? handleOpenPlanModal : handleAdd}
            disabled={!allHaveAccountType && isOutOfStock}
            className="inline-flex h-9 items-center gap-1.5 rounded-[11px] px-3.5 text-[10px] sm:text-xs font-semibold whitespace-nowrap"
            style={{
              backgroundColor: (!allHaveAccountType && isOutOfStock) ? 'rgba(100,116,139,0.15)' : 'rgba(255,255,255,0.12)',
              border: (!allHaveAccountType && isOutOfStock) ? '1px solid rgba(148,163,184,0.25)' : '1px solid rgba(255,255,255,0.25)',
              color: (!allHaveAccountType && isOutOfStock) ? '#cbd5e1' : '#ffffff',
              backdropFilter: 'blur(4px)',
            }}
          >
            <ShoppingCart className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[rgba(255,255,255,0.7)]" />
            <span>
              {allHaveAccountType ? 'Ver planes disponibles' : (isOutOfStock ? 'Agotado' : 'Añadir al Carrito')}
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
