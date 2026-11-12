import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Gamepad2, Loader2, ShoppingCart, Wallet } from 'lucide-react';
import { useGamingProducts, type GamingProduct } from '@/hooks/useGamingProducts';
import useResellerGamingPrice from '@/hooks/useResellerGamingPrice';
import { useCurrency } from '@/context/CurrencyContext';
import { catalogCardBackground, getGamingGroupStyles, logoContrastFilter, priceGlowStyle } from '@/lib/serviceStyles';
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
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:gap-3.5">
        {groups.map((group, index) => {
          const serviceStyles = getGamingGroupStyles(group.gameName, group.items);
          const logoItem = group.items.find((i) => i.image_url);
          const logo = logoItem?.image_url;
          const logoScale = (logoItem?.image_scale ?? 100) / 100;
          const prices = group.items.map((i) => getPrice(i.id, i.price));
          const cheapest = Math.min(...prices);
          // Las recargas no traen descripción propia: se arma con lo que pide
          // el producto (el mismo dato que se pide en el checkout).
          const sample = group.items[0];
          const description = category === 'gift_card'
            ? 'Tarjeta de regalo con código digital.'
            : sample?.requires_player_id
              ? `Recarga directo a tu ${(sample.player_id_label || 'ID de jugador').trim()}.`
              : 'Recarga directo a tu cuenta.';

          return (
            <motion.div
              key={group.gameName}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: Math.min(index * 0.05, 0.3) }}
              className="group relative h-full rounded-[18px] overflow-hidden flex flex-col min-w-0 w-full max-w-[320px] mx-auto md:max-w-none px-2.5 pt-3 pb-3 min-[481px]:px-3.5 min-[481px]:pt-3.5 min-[481px]:pb-4 transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_24px_50px_-22px_var(--card-glow)]"
              style={{ background: catalogCardBackground(serviceStyles), border: `1px solid ${serviceStyles.border}`, ['--card-glow' as string]: `${serviceStyles.accent}b3` }}
            >
              <span className="absolute top-2.5 right-2.5 z-10 rounded-full border border-[#1a8cff] bg-[#1a8cff] px-[9px] py-1 text-[10px] font-bold uppercase leading-4 tracking-[0.08em] text-white">
                Nuevo
              </span>

              {/* Sin overflow-hidden: recortaba el resplandor del logo. */}
              <div className="relative flex items-center justify-center mt-[22px] h-[84px] min-[481px]:mt-[18px] min-[481px]:h-[112px]">
                {/* Luz suave detrás del logo: despega los logos oscuros
                    (Disney+, Max...) del fondo del mismo color. */}
                <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-[92px] w-[92px] min-[481px]:h-[120px] min-[481px]:w-[120px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.16),rgba(255,255,255,0.05)_45%,transparent_70%)]" />
                {logo ? (
                  <img
                    src={logo}
                    alt={group.gameName}
                    className="relative w-auto h-auto max-w-[76%] max-h-[78px] min-[481px]:max-h-[104px] object-contain"
                    style={{ transform: `scale(${logoScale})`, filter: logoContrastFilter(serviceStyles.accent) }}
                    loading="lazy"
                  />
                ) : (
                  <Gamepad2 className="w-12 h-12" style={{ color: serviceStyles.accent }} />
                )}
              </div>

              <div className="mt-2.5 flex flex-col flex-1 gap-2.5 text-center">
                {/* Misma estructura que ProductCard: título con alto reservado,
                    etiqueta, píldora del plan, precio y botón alineados. */}
                <h3 className="font-display font-bold text-sm min-[481px]:text-[17px] leading-[1.25] tracking-[-0.01em] text-foreground min-h-[36px] min-[481px]:min-h-[42px] flex items-center justify-center [text-wrap:balance]">
                  {group.gameName}
                </h3>
                <p className="h-[13px] text-[10px] font-bold uppercase leading-[13px] tracking-[0.14em] text-[#98a1b3] truncate">
                  Elegí tu recarga
                </p>

                <div
                  className="h-[38px] w-full flex items-center justify-center gap-1.5 rounded-full border px-2 min-[481px]:px-3.5 text-xs min-[481px]:text-[13px] font-semibold text-white/90"
                  style={{ borderColor: serviceStyles.border, backgroundColor: 'rgba(4,6,11,0.55)' }}
                >
                  <Wallet className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  <span className="truncate">
                    {group.items.length === 1 ? '1 monto' : 'Varios montos'}
                  </span>
                </div>

                <div className="flex-1">
                  <p className="h-[54px] min-[481px]:h-[57px] text-xs leading-[18px] min-[481px]:text-[13px] min-[481px]:leading-[19px] text-[#98a1b3] [text-wrap:pretty] line-clamp-3">
                    {description}
                  </p>
                </div>

                <div className="flex flex-col items-center pt-1.5">
                  <span className="text-[10px] font-bold uppercase leading-4 tracking-[0.14em] text-[#98a1b3]">
                    Desde
                  </span>
                  <span className="font-display font-bold text-[22px] min-[481px]:text-[30px] leading-[1.15]" style={priceGlowStyle(serviceStyles.accent)}>
                    {formatPrice(cheapest)}
                  </span>
                  <span className="text-xs leading-[1.6] text-[#98a1b3]">
                    {formatMoney(convertToVES(cheapest), 'VES')}
                  </span>
                </div>

                <button
                  onClick={() => setSelectedGroup(group)}
                  className="mt-auto w-full flex h-10 min-[481px]:h-11 items-center justify-center gap-1.5 rounded-xl border border-[color:var(--btn-border)] bg-[rgba(4,6,11,0.55)] px-3.5 text-xs min-[481px]:text-[13px] font-semibold text-white transition-all duration-300 hover:border-[color:var(--btn-fill)] hover:bg-[var(--btn-fill)] hover:text-[#04060b] active:scale-95"
                  style={{ backdropFilter: 'blur(4px)', ['--btn-border' as string]: serviceStyles.border, ['--btn-fill' as string]: serviceStyles.accent }}
                >
                  <ShoppingCart className="w-4 h-4" />
                  Ver recargas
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
