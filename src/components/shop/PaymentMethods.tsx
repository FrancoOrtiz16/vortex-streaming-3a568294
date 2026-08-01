import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

export interface PaymentMethod {
  id: string;
  method_name: string;
  method_type: string;
  account_info: string;
  instructions: string | null;
  sort_order?: number | null;
}

const PREFERRED_METHOD_ORDER = [
  'Pago Móvil',
  'Transferencia',
  'Zelle',
  'Binance',
  'Zinli',
  'PayPal',
];

const normalizeMethodType = (value: string) =>
  value.replace(/[_-]/g, ' ').replace(/\s+/g, ' ').trim();

const getMethodRank = (method: PaymentMethod) => {
  const normalized = normalizeMethodType(method.method_type).toLowerCase();
  const preferredIndex = PREFERRED_METHOD_ORDER.findIndex(
    (item) => item.toLowerCase() === normalized
  );
  return preferredIndex >= 0 ? preferredIndex : PREFERRED_METHOD_ORDER.length;
};

interface Props {
  selectedId: string | null;
  onSelect: (method: PaymentMethod) => void;
}

const PaymentMethods = ({ selectedId, onSelect }: Props) => {
  const [methods, setMethods] = useState<PaymentMethod[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const { data, error } = await supabase
          .from('payment_methods')
          .select('id, method_name, method_type, account_info, instructions, sort_order')
          .eq('is_active', true)
          .order('sort_order');

        if (error) {
          console.error('[PaymentMethods] Error loading payment methods:', error.message);
          setError(error.message || 'Error al cargar los métodos de pago.');
          setMethods([]);
        } else if (!data || data.length === 0) {
          setError('No hay métodos de pago activos disponibles.');
          setMethods([]);
        } else {
          const fetchedMethods = data as PaymentMethod[];
          const orderedMethods = fetchedMethods.slice().sort((a, b) => {
            const orderA = a.sort_order ?? 999;
            const orderB = b.sort_order ?? 999;
            if (orderA !== orderB) return orderA - orderB;

            const rankA = getMethodRank(a);
            const rankB = getMethodRank(b);
            if (rankA !== rankB) return rankA - rankB;

            return normalizeMethodType(a.method_type).localeCompare(normalizeMethodType(b.method_type));
          });
          setMethods(orderedMethods);
        }
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        console.error('[PaymentMethods] Error fetching payment methods:', err);
        setError(errorMessage || 'Error al cargar los métodos de pago.');
        setMethods([]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-[20px] border border-rose-500/25 bg-rose-500/10 p-4 text-sm text-rose-200">
        {error}
      </div>
    );
  }

  if (!methods || methods.length === 0) {
    return (
      <div className="rounded-[20px] border border-white/10 bg-white/5 p-4 text-sm text-white/55">
        No hay métodos de pago disponibles en este momento. Intenta más tarde.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {methods.map((m, i) => (
        <motion.button
          key={m.id}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.05 }}
          onClick={() => onSelect(m)}
          className={`w-full rounded-[20px] border p-4 text-left transition-all duration-200 flex items-center gap-4 group ${
            selectedId === m.id
              ? 'border-primary/40 bg-primary/10 shadow-[0_0_0_1px_rgba(255,255,255,0.02)]'
              : 'border-white/10 bg-white/5 hover:border-primary/30 hover:bg-white/10'
          }`}
        >
          <div className={`w-14 h-14 rounded-[16px] flex items-center justify-center font-bold text-lg transition-all duration-200 ${
            selectedId === m.id
              ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20'
              : 'bg-white/10 text-white/70 group-hover:bg-primary/15 group-hover:text-primary'
          }`}>
            {m.method_name.charAt(0)}
          </div>
          <div className="flex-1">
            <p className="font-display font-semibold text-base leading-tight text-white">{m.method_name}</p>
            <p className="text-[11px] uppercase tracking-[0.28em] text-white/45 mt-1">
              {normalizeMethodType(m.method_type)}
            </p>
          </div>
          {selectedId === m.id && (
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              className="w-6 h-6 rounded-full bg-primary flex items-center justify-center"
            >
              <div className="w-2.5 h-2.5 rounded-full bg-primary-foreground" />
            </motion.div>
          )}
        </motion.button>
      ))}
    </div>
  );
};

export default PaymentMethods;
