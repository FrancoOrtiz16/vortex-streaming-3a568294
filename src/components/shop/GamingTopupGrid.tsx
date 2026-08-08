import { useMemo, useState } from 'react';
import { Gamepad2, Loader2, Plus } from 'lucide-react';
import { useGamingProducts, type GamingProduct } from '@/hooks/useGamingProducts';
import useResellerGamingPrice from '@/hooks/useResellerGamingPrice';
import GamingTopupDialog from './GamingTopupDialog';

const formatPrice = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const GamingTopupGrid = () => {
  const { products, loading } = useGamingProducts();
  const { getPrice } = useResellerGamingPrice();
  const [selected, setSelected] = useState<GamingProduct | null>(null);

  const groups = useMemo(() => {
    const map = new Map<string, GamingProduct[]>();
    products.forEach((p) => {
      const list = map.get(p.game_name) || [];
      list.push(p);
      map.set(p.game_name, list);
    });
    return Array.from(map.entries()).map(([gameName, items]) => ({
      gameName,
      items: items.sort((a, b) => a.sort_order - b.sort_order),
    }));
  }, [products]);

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
        <h3 className="font-display font-semibold text-lg text-slate-300 mb-2">Sin recargas disponibles</h3>
        <p className="text-sm text-slate-400">Vuelve pronto para más denominaciones</p>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {groups.map((group) => (
          <div key={group.gameName} className="glass rounded-2xl p-4 flex flex-col">
            <div className="flex items-center gap-2.5 mb-3">
              <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
                <Gamepad2 className="w-4.5 h-4.5 text-primary" />
              </div>
              <h3 className="font-display font-bold text-base text-foreground">{group.gameName}</h3>
            </div>

            <div className="space-y-1.5">
              {group.items.map((item) => {
                const price = getPrice(item.id, item.price);
                return (
                  <button
                    key={item.id}
                    onClick={() => setSelected(item)}
                    className="w-full flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/30 hover:bg-secondary/50 px-3 py-2 transition-colors text-left"
                  >
                    <span className="text-sm text-foreground">
                      {item.package_name}
                      {item.badge && (
                        <span className="ml-2 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wide gradient-neon text-primary-foreground">
                          {item.badge}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0 font-display font-semibold text-sm text-foreground">
                      {formatPrice(price)}
                      <Plus className="w-3.5 h-3.5 text-primary" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <GamingTopupDialog
        product={selected}
        price={selected ? getPrice(selected.id, selected.price) : 0}
        onOpenChange={(open) => { if (!open) setSelected(null); }}
      />
    </>
  );
};

export default GamingTopupGrid;
