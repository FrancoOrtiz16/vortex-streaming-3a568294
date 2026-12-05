import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { AdminDrawer } from '../AdminDrawer';

type Delivery = Database['public']['Functions']['admin_recent_binance_transfer_deliveries']['Returns'][number];

function RecentPayIdDeliveryList() {
  const [deliveries, setDeliveries] = useState<Delivery[] | 'loading' | 'error'>('loading');

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const { data, error } = await supabase.rpc('admin_recent_binance_transfer_deliveries');
      if (active) setDeliveries(error ? 'error' : data);
    };

    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  if (deliveries === 'loading') return <p role="status" className="text-sm text-muted-foreground">Cargando entregas…</p>;
  if (deliveries === 'error') return <p role="alert" className="text-sm text-muted-foreground">No se pudieron cargar las entregas.</p>;
  if (deliveries.length === 0) return <p className="text-sm text-muted-foreground">No hay entregas recientes por Pay ID.</p>;

  return (
    <ul className="admin-table-card divide-y divide-border">
      {deliveries.map((payment) => (
        <li key={payment.payment_id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 p-3 text-sm">
          <div>
            <p className="font-medium">{payment.is_renewal ? 'Renovación completada' : 'Entrega completada'}</p>
            <time dateTime={payment.paid_at} className="text-xs text-muted-foreground">
              {new Date(payment.paid_at).toLocaleString('es-VE')}
            </time>
          </div>
          <span className="whitespace-nowrap font-semibold tabular-nums">{payment.amount} {payment.currency}</span>
        </li>
      ))}
    </ul>
  );
}

export function RecentPayIdDeliveries() {
  const [open, setOpen] = useState(false);

  return (
    <AdminDrawer
      open={open}
      onOpenChange={setOpen}
      title="Entregas recientes por Pay ID"
      context="Últimos 10 pagos por Pay ID con entrega completada."
      trigger={(
        <button type="button" className="inline-flex h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[11px] border border-[#283042] bg-white/[0.03] px-3.5 text-[13px] font-semibold hover:bg-white/[0.07]">
          <History className="h-4 w-4" aria-hidden="true" />
          Historial Pay ID
        </button>
      )}
    >
      {open && <RecentPayIdDeliveryList />}
    </AdminDrawer>
  );
}
