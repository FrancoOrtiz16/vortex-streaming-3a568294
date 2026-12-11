import { supabase } from '@/integrations/supabase/client';
import { APPROVE_PAYMENT_NOTES_SOURCE, recentApprovalSinceISO, type RecentApproval } from '@/lib/recentApproval';

export async function fetchSubscriptionRecentApprovals(subscriptionIds?: string[]): Promise<Record<string, RecentApproval>> {
  const { data, error } = await supabase.rpc('subscription_recent_approvals', { p_subscription_ids: subscriptionIds });
  if (!error) return (data ?? {}) as unknown as Record<string, RecentApproval>;

  // Keep the existing manual marks available to Administration during rollout.
  if (error.code !== 'PGRST202' || subscriptionIds) throw error;
  const legacy = await supabase.from('payment_history')
    .select('subscription_id, is_renewal, created_at')
    .eq('status', 'approved')
    .gte('created_at', recentApprovalSinceISO())
    .like('notes', `%"source":"${APPROVE_PAYMENT_NOTES_SOURCE}"%`)
    .order('created_at', { ascending: false });
  if (legacy.error) throw legacy.error;
  const approvals: Record<string, RecentApproval> = {};
  for (const payment of legacy.data ?? []) {
    if (!payment.subscription_id || approvals[payment.subscription_id]) continue;
    approvals[payment.subscription_id] = { kind: payment.is_renewal ? 'renewed' : 'approved', at: payment.created_at };
  }
  return approvals;
}
