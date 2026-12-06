import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';
import { AdminDrawer, DrawerSection } from '../AdminDrawer';

type Sale = Database['public']['Functions']['admin_streaming_sale_margins']['Returns'][number];
type ComponentCost = { service_name: string; unit_usd: number | null };
const pageSize = 40;
const money = new Intl.NumberFormat('es-VE', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' });
const dateFormat = new Intl.DateTimeFormat('es-VE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Caracas' });
const amount = (value: number | null) => value === null ? 'Pendiente' : money.format(value);

export function StreamingSaleMargins({ start, end }: { start: Date; end: Date }) {
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Sale | null>(null);
  const client = useQueryClient();
  const sales = useQuery({
    queryKey: ['streaming-sale-margins', start.toISOString(), end.toISOString(), page],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_streaming_sale_margins', {
        p_start: start.toISOString(), p_end: end.toISOString(), p_offset: page * pageSize,
      });
      if (error) throw error;
      return data;
    },
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['streaming-sale-margins'] });
  useRealtimeRefresh('streaming-sale-margins', ['payment_history', 'subscriptions', 'combo_subscription_items', 'provider_costs'], () => void refresh());

  const rows = sales.data?.slice(0, pageSize) ?? [];
  return (
    <section className="admin-table-card" aria-labelledby="streaming-margin-title">
      <div className="card-header">
        <div>
          <h3 id="streaming-margin-title" className="font-display text-[15px] font-semibold">Ganancia por venta de streaming</h3>
          <p className="mt-1 text-[11px] text-slate-400">Compras individuales, combos y renovaciones del período.</p>
        </div>
        <button type="button" className="admin-btn" disabled={sales.isFetching} onClick={() => void refresh()}><RefreshCw className="h-3.5 w-3.5" />Actualizar</button>
      </div>
      {sales.isPending && <p className="p-4 text-sm text-slate-400" role="status">Cargando ventas…</p>}
      {sales.isError && <p className="p-4 text-sm text-rose-300" role="alert">No se pudo cargar el margen por venta.</p>}
      {sales.isSuccess && !rows.length && <p className="p-4 text-sm text-slate-400">No hay ventas en esta página.</p>}
      {rows.length > 0 && (
        <table className="support-table">
          <thead><tr>{['Servicio', 'Fecha', 'Cobrado', 'Costo', 'Ganancia', 'Acciones'].map((label) => <th className="text-left" scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => {
              const margin = row.revenue_usd !== null && row.cost_usd !== null ? row.revenue_usd - row.cost_usd : null;
              return (
                <tr key={row.payment_id}>
                  <td className="tname"><span>{row.service_name}</span>{row.is_renewal && <span className="status-chip info ml-2">Renovación</span>}</td>
                  <td data-l="Fecha">{dateFormat.format(new Date(row.sold_at))}</td>
                  <td data-l="Cobrado">{amount(row.revenue_usd)}</td>
                  <td data-l="Costo">{amount(row.cost_usd)}</td>
                  <td data-l="Ganancia"><span className={`status-chip ${margin === null ? 'warning' : margin < 0 ? 'danger' : 'success'}`}>{amount(margin)}</span></td>
                  <td data-l=""><button type="button" className="admin-btn" onClick={() => setSelected(row)}>{row.cost_usd === null ? 'Revisar costo' : 'Ver costo'}</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {(page > 0 || (sales.data?.length ?? 0) > pageSize) && (
        <div className="admin-paginator">
          <span>Página {page + 1}</span>
          <div className="support-actions">
            {page > 0 && <button type="button" className="admin-btn" onClick={() => setPage(page - 1)}><ChevronLeft className="h-3.5 w-3.5" />Anterior</button>}
            {(sales.data?.length ?? 0) > pageSize && <button type="button" className="admin-btn" onClick={() => setPage(page + 1)}>Siguiente<ChevronRight className="h-3.5 w-3.5" /></button>}
          </div>
        </div>
      )}
      {selected?.cost_usd === null && <ReconcileSale sale={selected} close={() => setSelected(null)} refresh={refresh} />}
      {selected && selected.cost_usd !== null && (
        <AdminDrawer open onOpenChange={(open) => { if (!open) setSelected(null); }} title={selected.service_name}
          context="Costo de la venta">
          <DrawerSection title="Costo registrado por acceso" icon={Calculator}>
            <div className="full space-y-3 text-sm">
              <ComponentCosts components={selected.components as unknown as ComponentCost[]} />
              <p className="font-semibold">Total {amount(selected.cost_usd)}</p>
            </div>
          </DrawerSection>
        </AdminDrawer>
      )}
    </section>
  );
}

function ComponentCosts({ components }: { components: ComponentCost[] }) {
  return (
    <ul className="space-y-2">
      {components.map((part, index) => (
        <li key={index} className="flex justify-between gap-2"><span>{part.service_name}</span><strong>{amount(part.unit_usd)}</strong></li>
      ))}
    </ul>
  );
}

function ReconcileSale({ sale, close, refresh }: { sale: Sale; close: () => void; refresh: () => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const preview = useQuery({
    queryKey: ['streaming-sale-cost-preview', sale.payment_id],
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_reconcile_streaming_sale', { p_payment: sale.payment_id });
      if (error) throw error;
      return data[0];
    },
  });
  const cost = preview.data?.suggested_usd ?? null;

  async function save() {
    if (cost === null) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('admin_reconcile_streaming_sale', {
        p_payment: sale.payment_id, p_expected_cost: cost,
      });
      if (error) throw error;
      await refresh();
      toast.success(data[0]?.saved ? 'Costo de la venta registrado' : 'La venta ya tiene un costo registrado');
      close();
    } catch (error) {
      toast.error(typeof error === 'object' && error && 'message' in error ? String(error.message) : 'No se pudo registrar el costo');
      void preview.refetch();
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminDrawer open onOpenChange={(open) => { if (!open && !saving) close(); }} title={sale.service_name}
      context="Conciliación de la venta"
      footer={<><button type="button" className="admin-btn primary" disabled={cost === null || saving || preview.isFetching} onClick={() => void save()}>Confirmar costo histórico</button><button type="button" className="admin-btn" onClick={close} disabled={saving}>Cerrar</button></>}>
      <DrawerSection title="Costo disponible en Stock" icon={Calculator}>
        {preview.isPending && <p className="full text-sm" role="status">Cargando costos…</p>}
        {preview.isError && <p className="full text-sm text-rose-300" role="alert">No se pudieron consultar los costos.</p>}
        {preview.data && (
          <div className="full space-y-3 text-sm">
            <ComponentCosts components={preview.data.components as unknown as ComponentCost[]} />
            {cost === null ? <p>Registra en Stock el costo pagado de cada acceso asignado.</p>
              : <p>Total {amount(cost)}. Confirma solo si corresponde al costo de esta venta.</p>}
          </div>
        )}
      </DrawerSection>
    </AdminDrawer>
  );
}
