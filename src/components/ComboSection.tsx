import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useCurrency } from '@/context/CurrencyContext';
import { getServiceSkin } from '@/lib/storeTheme';
import { useCart } from '@/hooks/useCart';
import { getDurationDaysFromLabel } from '@/lib/durationVariants';
import { toast } from 'sonner';
import { ShoppingCart, Check } from 'lucide-react';

interface ComboRow {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  image_url: string | null;
  plan_type: string | null;
  badge: string | null;
  category: string | null;
}

const hasRealImage = (src?: string | null) =>
  !!src && src.trim() !== '' && !src.includes('placeholder');

const formatUsd = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const ComboSection = () => {
  const [combos, setCombos] = useState<ComboRow[]>([]);
  const [loading, setLoading] = useState(true);
  const { rate } = useCurrency();
  const { addItem } = useCart();
  const [addedId, setAddedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const { data, error } = await supabase
          .from('services')
          .select('id, name, description, price, image_url, plan_type, badge, category, is_available, sort_order')
          .eq('is_available', true)
          .ilike('category', '%combo%')
          .order('sort_order', { ascending: true });

        if (!active) return;
        if (error) throw error;
        setCombos((data ?? []) as unknown as ComboRow[]);
      } catch (err) {
        console.warn('[ComboSection] No se pudieron cargar los combos', err);
        if (active) setCombos([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, []);

  const visible = useMemo(() => combos.filter((c) => Number(c.price ?? 0) > 0), [combos]);

  if (loading || visible.length === 0) return null;

  const handleAdd = (combo: ComboRow) => {
    const durationDays = getDurationDaysFromLabel(combo.plan_type);
    addItem({
      id: combo.id,
      name: combo.name,
      description: combo.description ?? '',
      price: Number(combo.price ?? 0),
      category: combo.category ?? 'combos',
      image: combo.image_url ?? '/placeholder.svg',
      badge: combo.badge ?? undefined,
      duration_days: durationDays,
      cart_key: `${combo.id}-${durationDays}`,
    });
    toast.success(`${combo.name} añadido al carrito`);
    setAddedId(combo.id);
    window.setTimeout(() => setAddedId((current) => (current === combo.id ? null : current)), 1400);
  };

  return (
    <section className="vx-wrap vx-sec-tight">
      <div className="mb-6">
        <span className="vx-eyebrow">Combos</span>
        <h2 className="mt-3 font-display text-[1.6rem] font-bold leading-[1.15] tracking-[-0.02em] text-white">
          Dos plataformas, <span className="gold-text">un solo pago</span>
        </h2>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 sm:gap-3.5">
        {visible.map((combo) => {
          const skin = getServiceSkin(combo.name);
          const price = Number(combo.price ?? 0);
          const isAdded = addedId === combo.id;
          const includes = combo.name
            .split(/\s*\+\s*/)
            .map((part) => part.trim())
            .filter((part) => part.length > 0);

          return (
            <article
              key={combo.id}
              className="relative flex min-w-0 flex-col overflow-hidden rounded-[16px]"
              style={{ background: skin.background, border: `1px solid ${skin.border}` }}
            >
              {combo.badge && (
                <span
                  className="absolute right-2.5 top-2.5 rounded-full px-2.5 py-[3px] text-[9px] font-bold uppercase tracking-[0.16em] text-white"
                  style={{ background: 'linear-gradient(135deg, hsl(210 100% 55%), hsl(210 100% 65%))' }}
                >
                  {combo.badge}
                </span>
              )}

              <div className={`flex items-start gap-2.5 px-4 pt-4 ${combo.badge ? 'pr-[74px]' : ''}`}>
                <span
                  className="flex h-[38px] w-[38px] flex-shrink-0 items-center justify-center overflow-hidden rounded-[11px]"
                  style={{ background: 'rgba(255,255,255,0.08)', border: `1px solid ${skin.border}` }}
                >
                  {hasRealImage(combo.image_url) ? (
                    <img src={combo.image_url as string} alt="" className="h-full w-full object-contain p-1" loading="lazy" />
                  ) : (
                    <span className="font-display text-[15px] font-bold" style={{ color: skin.accent }}>
                      {(combo.name || 'C').trim().charAt(0).toUpperCase()}
                    </span>
                  )}
                </span>
                <span className="min-w-0">
                  <h3 className="font-display text-[14.5px] font-bold leading-[1.25] tracking-[-0.02em] text-white">{combo.name}</h3>
                  <p className="mt-[3px] text-[9.5px] uppercase tracking-[0.2em]" style={{ color: 'rgba(255,255,255,0.45)' }}>
                    {combo.plan_type || 'Combo mensual'}
                  </p>
                </span>
              </div>

              {combo.description && (
                <p className="mx-4 mt-3 flex-1 text-[12.5px] leading-[1.5]" style={{ color: 'rgba(255,255,255,0.55)' }}>
                  {combo.description}
                </p>
              )}

              {includes.length > 1 && (
                <div className="mx-4 mt-3 flex flex-wrap gap-1.5">
                  {includes.map((item) => (
                    <span
                      key={item}
                      className="rounded-full px-2.5 py-1 text-[10.5px]"
                      style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.72)' }}
                    >
                      {item}
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-3.5 flex items-end justify-between gap-2.5 px-4 pb-4 pt-3.5">
                <span className="min-w-0">
                  <span className="block font-display text-[23px] font-bold leading-[1.15] tracking-[-0.02em]" style={{ color: skin.accent }}>
                    {formatUsd(price)}
                  </span>
                  {typeof rate === 'number' && rate > 0 && (
                    <span className="text-[10.5px]" style={{ color: 'rgba(255,255,255,0.45)' }}>
                      {(price * rate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => handleAdd(combo)}
                  className="inline-flex h-9 flex-shrink-0 items-center gap-[7px] whitespace-nowrap rounded-[11px] px-3.5 text-[12px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
                  style={
                    isAdded
                      ? { background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.4)', color: '#5ee29a' }
                      : { background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.22)', color: '#ffffff' }
                  }
                >
                  {isAdded ? <Check className="h-3.5 w-3.5" /> : <ShoppingCart className="h-3.5 w-3.5" />}
                  {isAdded ? 'Añadido' : 'Añadir'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};

export default ComboSection;
