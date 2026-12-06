import { supabase } from '@/integrations/supabase/client';
import type { ComboCostsBySubscription } from '../../supabase/functions/_shared/profitCore';

export async function fetchComboSubscriptionCosts(subscriptionIds: string[]): Promise<ComboCostsBySubscription> {
  const costs: ComboCostsBySubscription = {};
  const chunkSize = 250;

  for (let offset = 0; offset < subscriptionIds.length; offset += chunkSize) {
    const { data, error } = await supabase.rpc('admin_combo_subscription_costs', {
      p_subscription_ids: subscriptionIds.slice(offset, offset + chunkSize),
    });
    if (error) {
      // The exact catalog fallback stays available while the migration rolls out.
      if (error.code !== 'PGRST202') console.error('Error cargando costos de combos', error.code);
      break;
    }
    for (const row of data ?? []) costs[row.subscription_id] = row;
  }

  return costs;
}


export type LatestSaleMargins = Record<string, { revenue_usd: number | null; cost_usd: number | null }>;

export async function fetchLatestSaleMargins(subscriptionIds: string[]): Promise<LatestSaleMargins> {
  const margins: LatestSaleMargins = {};
  const chunkSize = 250;

  for (let offset = 0; offset < subscriptionIds.length; offset += chunkSize) {
    const { data, error } = await supabase.rpc('admin_latest_streaming_margins', {
      p_subscription_ids: subscriptionIds.slice(offset, offset + chunkSize),
    });
    if (error) {
      if (error.code !== 'PGRST202') console.error('Error cargando márgenes registrados', error.code);
      break;
    }
    for (const row of data ?? []) margins[row.subscription_id] = row;
  }

  return margins;
}
