import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Gamepad2, Loader2, ShoppingCart, Wallet } from 'lucide-react';
import { useGamingProducts, type GamingProduct } from '@/hooks/useGamingProducts';
import useResellerGamingPrice from '@/hooks/useResellerGamingPrice';
import { useCurrency } from '@/context/CurrencyContext';
import { catalogCardBackground, getGamingGroupStyles, priceGlowStyle } from '@/lib/serviceStyles';
import { formatUsdPrice as formatPrice } from '@/lib/priceFormat';
import GamingTopupDialog from './GamingTopupDialog';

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
  const { convertToVES, formatMoney } = useCurrency();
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
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:gap-3">
        {groups.map((group, index) => {
          const serviceStyles = getGamingGroupStyles(group.gameName, group.items);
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
              className="group relative h-full rounded-[18px] overflow-hidden flex flex-col min-w-0 w-full max-w-[320px] mx-auto md:max-w-none transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_24px_50px_-22px_var(--card-glow)]"
              style={{ background: catalogCardBackground(serviceStyles), border: `1px solid ${serviceStyles.border}`, ['--card-glow' as string]: `${serviceStyles.accent}b3` }}
            >
              <span className="absolute top-2 right-2 sm:top-3 sm:right-3 z-10 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-[0.625rem] sm:text-[10px] font-bold uppercase tracking-wider gradient-neon text-primary-foreground">
                Nuevo
              </span>

              <div className="relative flex items-center justify-center h-28 sm:h-32 md:h-36 px-3 pt-7 pb-2 sm:px-4 sm:pt-8 overflow-hidden">
                {logo ? (
                  <img
                    src={logo}
                    alt={group.gameName}
                    className="w-full h-auto object-contain"
                    style={{ maxHeight: 'clamp(4.5rem, 10vw, 6.75rem)', maxWidth: '78%', transform: `scale(${logoScale})`, filter: `drop-shadow(0 12px 24px ${serviceStyles.accent}73)` }}
                    loading="lazy"
                  />
                ) : (
                  <Gamepad2 className="w-12 h-12" style={{ color: serviceStyles.accent }} />
                )}
              </div>

              <div className="px-3 sm:px-4 md:px-5 pb-3 sm:pb-4 md:pb-5 flex flex-col flex-1 text-center">
                {/* Misma estructura que ProductCard: título con alto reservado,
                    etiqueta, píldora del plan, precio y botón alineados. */}
                <h3 className="font-display font-bold text-sm sm:text-base md:text-lg leading-tight text-foreground mb-1 min-h-[2.5em] line-clamp-2">
                  {group.gameName}
                </h3>
                <p className="text-[0.625rem] sm:text-xs uppercase tracking-widest text-[hsl(var(--foreground)/0.6)] mb-2 sm:mb-3 min-h-[1.25em] truncate">
                  Elegí tu recarga
                </p>

                <div
                  className="mb-2 sm:mb-4 mx-auto w-full max-w-[260px] flex items-center justify-center gap-1.5 rounded-full border px-2.5 sm:px-3 py-1.5 sm:py-2 text-[0.6875rem] sm:text-sm font-semibold text-white/90"
                  style={{ borderColor: serviceStyles.border, backgroundColor: 'rgba(4,6,11,0.55)' }}
                >
                  <Wallet className="w-3 h-3 sm:w-3.5 sm:h-3.5 opacity-60 shrink-0" />
                  <span className="truncate">
                    {group.items.length} {group.items.length === 1 ? 'monto' : 'montos'}
                  </span>
                </div>

                <div className="mb-2 sm:mb-4 flex-1 flex flex-col items-center justify-end gap-0.5">
                  <span className="text-[0.625rem] sm:text-xs uppercase tracking-widest text-[hsl(var(--foreground)/0.5)]">
                    Desde
                  </span>
                  <span className="font-display font-bold text-2xl sm:text-[1.875rem] leading-tight" style={priceGlowStyle(serviceStyles.accent)}>
                    {formatPrice(cheapest)}
                  </span>
                  <span className="text-[0.625rem] sm:text-xs text-[hsl(var(--foreground)/0.5)]">
                    {formatMoney(convertToVES(cheapest), 'VES')}
                  </span>
                </div>

                <button
                  onClick={() => setSelectedGroup(group)}
                  className="mt-auto w-full flex h-9 sm:h-10 md:h-11 items-center justify-center gap-1.5 sm:gap-2 rounded-xl border border-[color:var(--btn-border)] bg-[rgba(4,6,11,0.55)] text-[0.6875rem] sm:text-xs md:text-sm font-semibold text-white transition-all duration-300 hover:border-[color:var(--btn-fill)] hover:bg-[var(--btn-fill)] hover:text-[#04060b] active:scale-95"
                  style={{ backdropFilter: 'blur(4px)', ['--btn-border' as string]: serviceStyles.border, ['--btn-fill' as string]: serviceStyles.accent }}
                >
                  <ShoppingCart className="w-3 h-3 sm:w-3.5 sm:h-3.5 opacity-80" />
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
