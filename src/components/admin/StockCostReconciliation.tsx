import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ListChecks } from 'lucide-react';
import { AdminDrawer, DrawerSection } from './AdminDrawer';
import { supabase } from '@/integrations/supabase/client';

const labels: Record<string, string> = {
  stock_without_purchase: 'Stock sin compra registrada',
  unlinked_cost: 'Costo sin cuenta de Stock vinculada',
  multiple_account_costs: 'Cuenta con varios costos activos',
  stored_price_differs: 'El costo vigente difiere del monto pagado',
};

export function StockCostReconciliation() {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const report = useQuery({
    queryKey: ['stock-cost-reconciliation', page],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_stock_cost_reconciliation', { p_offset: page * 40 });
      if (error) throw error;
      return data;
    },
  });
  return (
    <>
      <button type="button" className="admin-btn" onClick={() => { setPage(0); setOpen(true); }}><ListChecks className="h-4 w-4" />Conciliar costos</button>
      {open && <AdminDrawer title="Conciliación de Stock y costos" open={open} onOpenChange={setOpen} context="Vista previa de registros por revisar">
        <DrawerSection title="Registros por revisar" icon={ListChecks}>
          {report.isPending && <p className="full text-sm" role="status">Cargando registros…</p>}
          {report.isError && <p className="full text-sm text-rose-300" role="alert">No se pudo consultar la conciliación.</p>}
          {report.data?.length === 0 && <p className="full text-sm">No hay registros por revisar en esta página.</p>}
          {report.data && (
            <ul className="full space-y-3">
              {report.data.slice(0, 40).map((row, index) => (
                <li className="rounded-lg border border-[#283042] p-3 text-sm" key={row.issue + (row.account_id ?? row.cost_id ?? index)}>
                  <p className="font-semibold">{row.service_name}</p>
                  <p className="text-xs text-slate-400">{labels[row.issue]}</p>
                  {row.paid_usd !== null && <p className="text-xs">{row.paid_usd.toFixed(2)} USD registrados</p>}
                  {row.account_id && <Link className="mt-2 inline-block text-xs text-sky-300" to={'/admin-access/stock?account=' + row.account_id}>Revisar en Stock</Link>}
                </li>
              ))}
            </ul>
          )}
          {(page > 0 || (report.data?.length ?? 0) > 40) && (
            <div className="full flex flex-wrap gap-2">
              {page > 0 && <button className="admin-btn" type="button" onClick={() => setPage(page - 1)}>Anterior</button>}
              {(report.data?.length ?? 0) > 40 && <button className="admin-btn" type="button" onClick={() => setPage(page + 1)}>Siguiente</button>}
            </div>
          )}
        </DrawerSection>
      </AdminDrawer>}
    </>
  );
}
