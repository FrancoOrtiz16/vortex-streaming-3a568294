import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Layers, RefreshCw, Loader2, AlertTriangle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface ComboInfo {
  id: string;
  name: string;
  price: number;
  is_available: boolean;
  is_upcoming: boolean;
}

interface BreakdownRow {
  combo_service_id: string;
  combo_name: string;
  included_service_id: string;
  included_service_name: string;
  profiles_available: number | null;
}

type BadgeColor = 'red' | 'amber' | 'green' | 'gray';

const stockBadge = (n: number | null): { color: BadgeColor; label: string } => {
  if (n === null) return { color: 'gray', label: 'Sin datos de stock' };
  if (n <= 0) return { color: 'red', label: 'Agotado' };
  if (n <= 2) return { color: 'amber', label: `Bajo (${n})` };
  return { color: 'green', label: `Disponible (${n})` };
};

const badgeClass: Record<BadgeColor, string> = {
  red: 'bg-red-500/15 text-red-400',
  amber: 'bg-amber-500/15 text-amber-400',
  green: 'bg-emerald-500/15 text-emerald-400',
  gray: 'bg-white/10 text-white/50',
};

export function ComboStockSection() {
  const [combos, setCombos] = useState<ComboInfo[]>([]);
  const [breakdown, setBreakdown] = useState<BreakdownRow[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAll = async () => {
    setLoading(true);
    const [combosRes, breakdownRes] = await Promise.all([
      supabase
        .from('services')
        .select('id, name, price, is_available, is_upcoming')
        .eq('category', 'Combos')
        .order('sort_order'),
      supabase.rpc('get_combo_stock_breakdown'),
    ]);

    if (combosRes.error) {
      toast.error('Error cargando combos');
      setCombos([]);
    } else {
      setCombos((combosRes.data as ComboInfo[]) || []);
    }

    if (breakdownRes.error) {
      toast.error('Error cargando stock de combos');
      setBreakdown([]);
    } else {
      setBreakdown((breakdownRes.data as BreakdownRow[]) || []);
    }

    setLoading(false);
  };

  useEffect(() => {
    fetchAll();

    const channel = supabase
      .channel('combo-stock-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'combo_items' }, fetchAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, fetchAll)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  return (
    <div className="px-3 sm:px-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Layers className="w-5 h-5 text-primary" />
          <h2 className="font-display font-bold text-xl">Stock de Combos ({combos.length})</h2>
        </div>
        <button
          type="button"
          onClick={fetchAll}
          disabled={loading}
          className="p-2 rounded-lg hover:bg-white/5 text-white/60 hover:text-white transition-colors disabled:opacity-50"
          title="Actualizar"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
        </button>
      </div>

      {loading ? (
        <Loader2 className="w-5 h-5 animate-spin text-white/40" />
      ) : combos.length === 0 ? (
        <p className="text-sm text-white/50">Todavía no hay combos en el catálogo.</p>
      ) : (
        <div className="space-y-3">
          {combos.map((combo, i) => {
            const components = breakdown.filter((b) => b.combo_service_id === combo.id);
            const withData = components.filter((c) => c.profiles_available !== null);
            // Si algún componente no tiene dato de stock (profiles_available
            // null), el mínimo de los que SÍ tienen dato podía mostrar
            // "Disponible (N)" ocultando que el componente sin datos es en
            // realidad el que está agotado — con cualquier componente
            // desconocido, el combo entero pasa a "Sin datos de stock" en
            // vez de afirmar una disponibilidad que no se puede verificar.
            const hasUnknownComponent = withData.length < components.length;
            const overallAvailable =
              !hasUnknownComponent && withData.length > 0
                ? Math.min(...withData.map((c) => c.profiles_available as number))
                : null;
            const badge = stockBadge(overallAvailable);

            return (
              <motion.div
                key={combo.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: i * 0.03 }}
                className="admin-card"
              >
                <div className="flex items-start justify-between gap-4 flex-wrap mb-3">
                  <div>
                    <h3 className="font-display font-semibold text-sm text-white flex items-center gap-2 flex-wrap">
                      {combo.name}
                      {!combo.is_available && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-white/60">
                          OCULTO
                        </span>
                      )}
                      {combo.is_upcoming && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-400">
                          PRÓXIMAMENTE
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-white/50 mt-1">${combo.price.toFixed(2)}</p>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${badgeClass[badge.color]}`}>
                    {badge.label}
                  </span>
                </div>

                {components.length === 0 ? (
                  <p className="text-xs text-white/40">
                    Este combo no tiene servicios configurados (sin filas en combo_items).
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {components.map((c) => {
                      const isBottleneck = overallAvailable !== null && c.profiles_available === overallAvailable;
                      return (
                        <div
                          key={c.included_service_id}
                          className="flex items-center justify-between text-xs bg-white/[0.03] rounded-lg px-3 py-2"
                        >
                          <span className="text-white/70">{c.included_service_name}</span>
                          <span
                            className={`flex items-center gap-1.5 font-medium ${
                              c.profiles_available === null
                                ? 'text-white/40'
                                : c.profiles_available <= 0
                                  ? 'text-red-400'
                                  : isBottleneck
                                    ? 'text-amber-400'
                                    : 'text-white/60'
                            }`}
                          >
                            {isBottleneck && c.profiles_available !== null && <AlertTriangle className="w-3 h-3" />}
                            {c.profiles_available === null ? 'Sin datos de stock' : `${c.profiles_available} disponibles`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
