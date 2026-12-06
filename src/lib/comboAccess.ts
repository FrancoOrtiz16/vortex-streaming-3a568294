import { supabase } from '@/integrations/supabase/client';
import type { ComboAccess } from '@/lib/comboCredentialChanges';

export async function fetchComboAccess(subscriptionId: string): Promise<ComboAccess[]> {
  const { data, error } = await supabase.rpc('get_combo_items_credentials_batch', {
    _subscription_ids: [subscriptionId],
  });

  if (error && error.code !== 'PGRST202' && error.code !== '42883') throw error;

  // La versión inicial de la RPC de lotes solo devolvía id y correo.
  const items = data ?? [];
  if (!error && items.every((item) => 'service_name' in item && 'credential_password' in item)) {
    return items.map(normalizeAccess);
  }

  const legacy = await supabase.rpc('get_combo_items_credentials', { _subscription_id: subscriptionId });
  if (legacy.error) throw legacy.error;
  return (legacy.data ?? []).map(normalizeAccess);
}

function normalizeAccess(item: ComboAccess): ComboAccess {
  return {
    id: item.id,
    service_name: item.service_name ?? '',
    credential_email: item.credential_email ?? '',
    credential_password: item.credential_password ?? '',
    profile_name: item.profile_name ?? '',
    profile_pin: item.profile_pin ?? '',
  };
}
