import { useEffect, useState, type ChangeEvent, type FC } from 'react';
import { motion } from 'framer-motion';
import { ShoppingCart, ChevronDown } from 'lucide-react';
import { Product } from '@/hooks/useProducts';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useCart } from '@/hooks/useCart';
import { useResponsive } from '@/hooks/useResponsive';
import { useOptimizedMotion, useWillChange } from '@/hooks/useOptimizedMotion';
import { toast } from 'sonner';
import { getDurationDaysFromLabel } from '@/lib/durationVariants';
import { supabase } from '@/integrations/supabase/client';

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

const ProductCard: FC<ProductCardProps> = ({ product, variants, index }) => {
  const { addItem } = useCart();
  const [selected, setSelected] = useState<Product>(product);
  const [isOutOfStock, setIsOutOfStock] = useState(false);
  const hasVariants = !!variants && variants.length > 1;
  const { isReseller, getPrice } = useResellerPrice();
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

  const handleAdd = () => {
    if (isOutOfStock) return;

    const durationDays = getDurationDaysFromLabel(selected.plan_type);

    addItem({
      id: selected.id,
      name: selected.name,
      description: selected.description,
      price: getPrice(selected.id, selected.price),
      category: selected.category,
      image: selected.image,
      badge: selected.badge || undefined,
      duration_days: durationDays,
      cart_key: `${selected.id}-${durationDays}`,
    });
    toast.success(`${selected.name} añadido al carrito`);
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

      {/* Contenedor de imagen responsivo */}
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

      {/* Contenedor de información responsivo */}
      <div className="px-3 sm:px-4 md:px-5 pb-3 sm:pb-4 md:pb-5 flex flex-col flex-1 text-center">
        <h3 className="font-display font-bold text-sm sm:text-base md:text-lg text-foreground mb-0.5 line-clamp-2">
          {hasVariants ? selected.group_name : selected.name}
        </h3>
        <p className="text-[0.625rem] sm:text-xs uppercase tracking-widest text-[hsl(var(--foreground)/0.6)] mb-2 sm:mb-4">
          Premium Mensual
        </p>

        {/* Select de variantes responsivo */}
        {hasVariants ? (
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
        ) : (
          selected.plan_type && (
            <p className="text-[0.625rem] sm:text-xs text-[hsl(var(--foreground)/0.6)] mb-2 sm:mb-4">{selected.plan_type}</p>
          )
        )}

        {/* Descripción responsiva */}
        <p className="text-[0.6875rem] sm:text-sm md:text-sm text-[hsl(var(--foreground)/0.55)] mb-2 sm:mb-4 line-clamp-2 flex-1">
          {selected.description}
        </p>

        {/* Precio responsivo */}
        <div className="font-display font-bold text-2xl sm:text-2.5xl md:text-3xl mb-2 sm:mb-4">
          <span
            style={{
              color: serviceStyles.accent,
            }}
          >
            {priceText}
          </span>
        </div>

        {isReseller && displayPrice !== selected.price && (
          <span style={{fontSize:'10px', color:'#a855f7', fontWeight:500}}>PRECIO RESELLER</span>
        )}

        {/* Botón responsivo */}
        <button
          onClick={handleAdd}
          disabled={isOutOfStock}
          className="w-full flex h-8 sm:h-9 md:h-10 items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:rounded-xl border border-[rgba(255,255,255,0.25)] bg-[rgba(255,255,255,0.12)] text-[0.625rem] sm:text-xs font-semibold text-white transition-all duration-300 will-change-transform hover:bg-[rgba(255,255,255,0.2)] hover:border-[rgba(255,255,255,0.4)] hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-[rgba(255,255,255,0.12)] disabled:hover:border-[rgba(255,255,255,0.25)]"
          style={{
            backgroundColor: isOutOfStock ? 'rgba(100,116,139,0.15)' : 'rgba(255,255,255,0.12)',
            borderColor: isOutOfStock ? 'rgba(148,163,184,0.25)' : 'rgba(255,255,255,0.25)',
            color: isOutOfStock ? '#cbd5e1' : '#ffffff',
            backdropFilter: 'blur(4px)',
          }}
        >
          <ShoppingCart className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[rgba(255,255,255,0.7)]" />
          <span className="hidden sm:inline">{isOutOfStock ? 'Agotado' : 'Añadir al Carrito'}</span>
          <span className="sm:hidden">{isOutOfStock ? 'Agotado' : 'Añadir'}</span>
        </button>
      </div>
    </motion.div>
  );
};

export default ProductCard;
