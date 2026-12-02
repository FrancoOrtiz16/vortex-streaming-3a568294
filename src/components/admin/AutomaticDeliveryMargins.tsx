import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

type Sale = Database['public']['Functions']['admin_automatic_delivery_margins']['Returns'][number];

const usd = new Intl.NumberFormat('es', { style: 'currency', currency: 'USD' });

export function AutomaticDeliveryMargins() {
  const [sales, setSales] = useState<Sale[]>([]);
  useEffect(() => {
    let active = true;
    void supabase.rpc('admin_automatic_delivery_margins').then(({ data }) => {
      if (active && data) setSales(data);
    });
    return () => { active = false; };
  }, []);

  if (sales.length === 0) return null;
  return (
    <section className="admin-table-card mb-6 overflow-x-auto">
      <div className="card-header font-semibold">Margen de entregas automáticas</div>
      <table className="w-full text-left text-sm">
        <thead><tr className="text-muted-foreground">
          <th className="p-3">Servicio</th><th className="p-3">Venta</th>
          <th className="p-3">Costo aplicado</th><th className="p-3">Margen bruto</th>
        </tr></thead>
        <tbody>
          {sales.map((sale) => (
            <tr key={sale.id} className="border-t border-border">
              <td className="p-3">{sale.service_name}
                <p className="text-xs text-muted-foreground">{new Date(sale.delivered_at).toLocaleDateString('es')}</p>
              </td>
              <td className="p-3">{usd.format(sale.revenue_usd)}</td>
              <td className="p-3">{sale.cost_usd === null ? 'Sin costo registrado' : usd.format(sale.cost_usd)}</td>
              <td className="p-3">{sale.margin_usd === null ? 'Pendiente' : usd.format(sale.margin_usd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
