import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { fetchBinanceTransfers, getTransferConfig } from './binanceTransferHistory.ts';

/**
 * Reads the Binance transfer history and matches pending transfer payments.
 * Runs only when a buyer checks a payment (no background schedule).
 */
export async function reconcilePendingTransfers(db: SupabaseClient) {
  const config = getTransferConfig();
  if (!config) throw new Error('Conciliación sin configurar');
  const until = Date.now();
  const { data: oldest, error } = await db.from('binance_payments').select('created_at')
    .eq('payment_channel', 'transfer').eq('recipient_pay_id', config.payId).eq('status', 'pending')
    .gte('created_at', new Date(until - 86400000).toISOString())
    .order('created_at').limit(1).maybeSingle();
  if (error) throw error;
  if (!oldest) return;
  const history = await fetchBinanceTransfers(config, new Date(oldest.created_at).getTime(), until);
  const { error: reconciliationError } = await db.rpc('reconcile_binance_transfers', {
    p_pay_id: config.payId, p_transfers: history, p_checked_through: new Date(until).toISOString(),
  });
  if (reconciliationError) throw reconciliationError;
}
