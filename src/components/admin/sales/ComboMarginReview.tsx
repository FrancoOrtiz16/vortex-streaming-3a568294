import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Calculator } from 'lucide-react';
import { toast } from 'sonner';
import { PREVIEW_WRITE_GUARD_ENABLED, supabase } from '@/integrations/supabase/client';
import { isLovablePreviewEnvironment } from '@/lib/lovablePreview';
import { AdminDrawer, DrawerSection } from '../AdminDrawer';

const money = new Intl.NumberFormat('es-VE', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' });
type ComponentCost = { service_name: string; unit_usd: number | null };

export function ComboMarginReview({ id, title, close, refresh }: {
  id: string;
  title: string;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const review = useQuery({
    queryKey: ['combo-margin-review', id],
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_review_combo_margin', { p_subscription_id: id });
      if (error) throw error;
      return data[0];
    },
  });
  const sale = review.data;
  const components = (sale?.components ?? []) as ComponentCost[];
  const canSave = Boolean(sale?.payment_id && sale.recorded_cost_usd === null && sale.suggested_usd !== null);

  async function save() {
    if (!sale?.payment_id || sale.suggested_usd === null) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('admin_reconcile_streaming_sale', {
        p_payment: sale.payment_id, p_expected_cost: sale.suggested_usd,
      });
      if (error) throw error;
      await refresh();
      toast.success(data[0]?.saved ? 'Costo de la venta confirmado' : 'La venta ya tiene un costo registrado');
      close();
    } catch (error) {
      toast.error(typeof error === 'object' && error && 'message' in error ? String(error.message) : 'No se pudo confirmar el costo');
      void review.refetch();
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminDrawer open onOpenChange={(open) => { if (!open && !saving) close(); }} title={title}
      context="Ganancia del combo"
      footer={<>
        {canSave && !(PREVIEW_WRITE_GUARD_ENABLED && isLovablePreviewEnvironment()) && (
          <button type="button" className="admin-btn primary" disabled={saving || review.isFetching} onClick={() => void save()}>
            Confirmar costo de esta venta
          </button>
        )}
        <Link className="admin-btn" to="/admin-access/stock">Ir a Stock</Link>
        <button type="button" className="admin-btn" disabled={saving} onClick={close}>Cerrar</button>
      </>}>
      <DrawerSection
        title="Costo por servicio"
        icon={Calculator}
        aside={components.length ? `${components.length} servicios` : undefined}
      >
        {review.isPending && <p className="full text-sm" role="status">Consultando costos…</p>}
        {review.isError && <p className="full text-sm text-rose-300" role="alert">No se pudo consultar el margen.</p>}
        {sale && (
          <div className="full space-y-3 text-sm">
            {components.length > 0 ? (
              <ul className="space-y-2">
                {components.map((part, index) => (
                  <li key={index} className="flex justify-between gap-2">
                    <span>{part.service_name}</span>
                    <strong>{part.unit_usd === null ? 'Costo pendiente' : money.format(part.unit_usd)}</strong>
                  </li>
                ))}
              </ul>
            ) : <p>Este combo no tiene servicios vinculados.</p>}
            {!sale.payment_id && <p>El combo aún no tiene un pago aprobado.</p>}
            {sale.payment_id && <p>Cobrado {sale.revenue_usd === null ? '· pendiente de conversión a USD' : money.format(sale.revenue_usd)}</p>}
            {sale.recorded_cost_usd !== null && <p>Costo registrado {money.format(sale.recorded_cost_usd)}</p>}
            {sale.recorded_cost_usd !== null && sale.revenue_usd !== null && (
              <p className="font-semibold">Ganancia registrada {money.format(sale.revenue_usd - sale.recorded_cost_usd)}</p>
            )}
            {canSave && sale.suggested_usd !== null && <p>Costo disponible {money.format(sale.suggested_usd)}. Confirma si corresponde al acceso entregado en esta venta.</p>}
            {components.some((part) => part.unit_usd === null) && <p>Verifica la entrega y el costo pagado en Stock de cada acceso pendiente.</p>}
          </div>
        )}
      </DrawerSection>
    </AdminDrawer>
  );
}
