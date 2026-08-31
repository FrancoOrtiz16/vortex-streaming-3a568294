import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Gamepad2, Loader2, ShoppingCart } from 'lucide-react';
import { useGamingProducts, type GamingProduct } from '@/hooks/useGamingProducts';
import useResellerGamingPrice from '@/hooks/useResellerGamingPrice';
import { getServiceStyles, priceGlowStyle } from '@/lib/serviceStyles';
import GamingTopupDialog from './GamingTopupDialog';

const formatPrice = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface GamingGroup {
  gameName: string;
  items: GamingProduct[];
}

interface GamingTopupGridProps {
  /** 'topup' = recargas normales, 'gift_card' = tarjetas de regalo. */
  category?: 'topup' | 'gift_card';
}

const GamingTopupGrid = ({ category = 'topup' }: GamingTopupGridProps) => {
  const { products, loading } = useGamingProducts();
  const { getPrice } = useResellerGamingPrice();
  const [selectedGroup, setSelectedGroup] = useState<GamingGroup | null>(null);

  const groups = useMemo<GamingGroup[]>(() => {
    const map = new Map<string, GamingProduct[]>();
    products
      .filter((p) => (category === 'gift_card' ? p.category === 'gift_card' : p.category !== 'gift_card'))
      .forEach((p) => {
        const list = map.get(p.game_name) || [];
        list.push(p);
        map.set(p.game_name, list);
      });
    return Array.from(map.entries()).map(([gameName, items]) => ({
      gameName,
      items: [...items].sort((a, b) => a.sort_order - b.sort_order),
    }));
  }, [products, category]);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div className="rounded-3xl border border-slate-700/30 bg-slate-800/10 p-8 text-center">
        <h3 className="font-display font-semibold text-lg text-slate-300 mb-2">
          {category === 'gift_card' ? 'Sin gift cards disponibles' : 'Sin recargas disponibles'}
        </h3>
        <p className="text-sm text-slate-400">Vuelve pronto para más denominaciones</p>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5 md:gap-3">
        {groups.map((group, index) => {
          const serviceStyles = getServiceStyles(group.gameName);
          const logoItem = group.items.find((i) => i.image_url);
          const logo = logoItem?.image_url;
          const logoScale = (logoItem?.image_scale ?? 100) / 100;
          const prices = group.items.map((i) => getPrice(i.id, i.price));
          const cheapest = Math.min(...prices);

          return (
            <motion.div
              key={group.gameName}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: Math.min(index * 0.05, 0.3) }}
              className="group relative rounded-2xl overflow-hidden flex flex-col min-w-0 w-full max-w-[320px] mx-auto md:max-w-none"
              style={{ background: serviceStyles.background, border: `1px solid ${serviceStyles.border}` }}
            >
              <span className="absolute top-2 right-2 sm:top-3 sm:right-3 z-10 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-[0.625rem] sm:text-[10px] font-bold uppercase tracking-wider gradient-neon text-primary-foreground">
                Nuevo
              </span>

              <div className="relative flex items-center justify-center h-24 sm:h-32 md:h-40 p-3 sm:p-4 md:p-6 overflow-hidden">
                {logo ? (
                  <img
                    src={logo}
                    alt={group.gameName}
                    className="w-full h-auto object-contain"
                    style={{ maxHeight: 'clamp(5rem, 12vw, 9rem)', maxWidth: '100%', transform: `scale(${logoScale})` }}
                    loading="lazy"
                  />
                ) : (
                  <Gamepad2 className="w-12 h-12" style={{ color: serviceStyles.accent }} />
                )}
              </div>

              <div className="px-3 sm:px-4 md:px-5 pb-3 sm:pb-4 md:pb-5 flex flex-col flex-1 text-center">
                <h3 className="font-display font-bold text-sm sm:text-base md:text-lg text-foreground mb-0.5 line-clamp-2">
                  {group.gameName}
                </h3>
                <p className="text-[0.625rem] sm:text-xs uppercase tracking-widest text-[hsl(var(--foreground)/0.6)] mb-2 sm:mb-4">
                  Elegí tu recarga
                </p>

                <div className="mb-2 sm:mb-4 flex-1 flex flex-col items-center justify-end gap-0.5">
                  <span className="text-[0.625rem] sm:text-xs uppercase tracking-widest text-[hsl(var(--foreground)/0.5)]">
                    Desde
                  </span>
                  <span className="font-display font-bold text-xl sm:text-2xl" style={priceGlowStyle(serviceStyles.accent)}>
                    {formatPrice(cheapest)}
                  </span>
                </div>

                <button
                  onClick={() => setSelectedGroup(group)}
                  className="w-full flex h-8 sm:h-9 md:h-10 items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:rounded-xl border border-[rgba(255,255,255,0.25)] bg-[rgba(255,255,255,0.12)] text-[0.625rem] sm:text-xs font-semibold text-white transition-all duration-300 hover:bg-[rgba(255,255,255,0.2)] hover:border-[rgba(255,255,255,0.4)] hover:opacity-90 active:scale-95"
                  style={{ backdropFilter: 'blur(4px)' }}
                >
                  <ShoppingCart className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[rgba(255,255,255,0.7)]" />
                  <span className="hidden sm:inline">Ver recargas disponibles</span>
                  <span className="sm:hidden">Ver recargas</span>
                </button>
              </div>
            </motion.div>
          );
        })}
      </div>

      <GamingTopupDialog
        group={selectedGroup}
        onOpenChange={(open) => { if (!open) setSelectedGroup(null); }}
      />
    </>
  );
};

export default GamingTopupGrid;
