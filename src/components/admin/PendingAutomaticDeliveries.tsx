import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

type TransferDelivery = Database['public']['Functions']['admin_recent_binance_transfer_deliveries']['Returns'][number];

type PendingPayment = Database['public']['Functions']['admin_pending_automatic_deliveries']['Returns'][number];

export function PendingAutomaticDeliveries() {
  const [payments, setPayments] = useState<PendingPayment[]>([]);
  const [completed, setCompleted] = useState<TransferDelivery[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    const [pending, recent] = await Promise.all([
      supabase.rpc('admin_pending_automatic_deliveries'),
      supabase.rpc('admin_recent_binance_transfer_deliveries'),
    ]);
    if (!pending.error) setPayments(pending.data);
    if (!recent.error) setCompleted(recent.data);

  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function retry(id: string) {
    setBusy(id);
    try {
      const { data, error } = await supabase.rpc('retry_binance_delivery', { p_payment_id: id });
      if (error) throw error;
      toast.info(data === 'delivered' ? 'Accesos entregados' : 'El pago sigue pendiente de entrega');
      await refresh();
    } catch {
      toast.error('No se pudo reintentar la entrega');
    } finally {
      setBusy(null);
    }
  }

  if (payments.length === 0 && completed.length === 0) return null;

  return (
    <section className="admin-table-card mb-6">
      {payments.length > 0 && <div className="card-header font-semibold">Pagos pendientes de atención</div>}
      <ul className="divide-y divide-border">
        {payments.map((payment) => (
          <li key={payment.payment_id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
            <div>
              <p>{payment.amount} {payment.currency} · {payment.delivery_status === 'transfer_review'
                ? 'Transferencia sin conciliar'
                : payment.delivery_status === 'manual' ? 'Entrega requiere revisión' : 'Entrega pendiente'}</p>
              <p className="break-all text-xs text-muted-foreground">{payment.payment_id}</p>
            </div>
            {payment.delivery_status !== 'transfer_review' && (
              <button type="button" className="admin-btn" disabled={busy !== null}
                onClick={() => void retry(payment.payment_id)}>Reintentar entrega</button>
            )}
          </li>
        ))}
      </ul>
      {completed.length > 0 && (
        <>
          <div className="card-header font-semibold">Entregas recientes por Pay ID</div>
          <ul className="divide-y divide-border">
            {completed.map((payment) => (
              <li key={payment.payment_id} className="p-3 text-sm">
                {payment.is_renewal ? 'Renovación completada' : 'Entrega completada'} · {payment.amount} {payment.currency}
                <p className="text-xs text-muted-foreground">{new Date(payment.paid_at).toLocaleString('es-VE')}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
