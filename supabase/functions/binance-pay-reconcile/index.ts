import { createClient } from 'npm:@supabase/supabase-js@2';
import { authenticateCronRequest } from '../_shared/cron-auth.ts';
import { fetchBinanceTransfers, getTransferConfig } from '../_shared/binanceTransferHistory.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'No autorizado' }, { status: 401 });
  const denied = authenticateCronRequest(req);
  if (denied) return denied;
  const config = getTransferConfig();
  if (!config) return Response.json({ error: 'Conciliación sin configurar' }, { status: 503 });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const until = Date.now();
  let historyError: string | null = null;
  try {
    const { data: oldest, error } = await db.from('binance_payments').select('created_at')
      .eq('payment_channel', 'transfer').eq('recipient_pay_id', config.payId).eq('status', 'pending')
      .gte('created_at', new Date(until - 86400000).toISOString())
      .order('created_at').limit(1).maybeSingle();
    if (error) throw error;
    if (oldest) {
      const history = await fetchBinanceTransfers(config, new Date(oldest.created_at).getTime(), until);
      const { error: reconciliationError } = await db.rpc('reconcile_binance_transfers', {
        p_pay_id: config.payId, p_transfers: history, p_checked_through: new Date(until).toISOString(),
      });
      if (reconciliationError) throw reconciliationError;
    }
  } catch (error) {
    historyError = error instanceof Error ? error.message : 'Error de conciliación';
    console.error('[binance-pay-reconcile]', historyError);
  }

  // Pending deliveries can still be recovered if the history API is unavailable.
  const { data: paid, error: deliveryQueryError } = await db.from('binance_payments').select('id')
    .eq('payment_channel', 'transfer').eq('status', 'paid').eq('delivery_status', 'pending')
    .order('paid_at').limit(100);
  if (deliveryQueryError) return Response.json({ error: 'No se pudo consultar la cola de entrega' }, { status: 500 });
  let delivered = 0;
  let deliveryErrors = 0;
  for (const payment of paid) {
    const { data, error } = await db.rpc('retry_binance_delivery', { p_payment_id: payment.id });
    if (error) {
      deliveryErrors += 1;
      console.error('[binance-pay-reconcile:delivery]', payment.id, error.code);
    } else if (data === 'delivered') delivered += 1;
  }
  return Response.json({ delivered, deliveryErrors, historyError }, { status: historyError || deliveryErrors ? 503 : 200 });
});
