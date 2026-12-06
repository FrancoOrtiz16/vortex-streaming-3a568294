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
  'Airtm',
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
  /** Carrito lateral: una sola columna y filas un poco más bajas. */
  compact?: boolean;
}

const PaymentMethods = ({ selectedId, onSelect, compact = false }: Props) => {
  const [methods, setMethods] = useState<PaymentMethod[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // El checkout puede cerrarse (desmontando este componente) antes de que
    // la consulta responda — sin este guard, la respuesta tardía terminaba
    // llamando a setState sobre un componente ya desmontado.
    let active = true;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('payment_methods')
          .select('id, method_name, method_type, account_info, instructions, sort_order')
          .eq('is_active', true)
          .order('sort_order');

        if (!active) return;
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
      } catch (err: any) {
        if (!active) return;
        console.error('[PaymentMethods] Error fetching payment methods:', err);
        setError(err?.message || 'Error al cargar los métodos de pago.');
        setMethods([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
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
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm text-rose-200">
        {error}
      </div>
    );
  }

  if (!methods || methods.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-secondary/60 p-4 text-sm text-muted-foreground">
        No hay métodos de pago disponibles en este momento. Intenta más tarde.
      </div>
    );
  }

  return (
    <div className={compact ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'}>
      {methods.map((m, i) => (
        <motion.button
          key={m.id}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.05 }}
          onClick={() => onSelect(m)}
          className={`rounded-xl border text-left transition-all duration-200 flex items-center gap-2.5 group ${compact ? 'px-3 py-2.5' : 'p-3'} ${
            selectedId === m.id
              ? 'bg-primary/10 border-primary'
              : 'bg-secondary/30 border-border hover:border-primary/40 hover:bg-secondary/50'
          }`}
        >
          <div className="w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm shrink-0 bg-primary/10 border border-primary/20 text-primary">
            {m.method_name.charAt(0)}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-display font-semibold text-sm leading-tight truncate">{m.method_name}</p>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest mt-0.5 truncate">
              {normalizeMethodType(m.method_type)}
            </p>
          </div>
          <div
            className={`w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
              selectedId === m.id ? 'border-primary' : 'border-border'
            }`}
          >
            {selectedId === m.id && <div className="w-2 h-2 rounded-full bg-primary" />}
          </div>
        </motion.button>
      ))}
    </div>
  );
};

export default PaymentMethods;
