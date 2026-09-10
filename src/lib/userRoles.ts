import { supabase } from '@/integrations/supabase/client';

async function fetchRoles(userId: string): Promise<string[]> {
  const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', userId);
  if (error) return [];
  return (data || []).map((r: { role: string }) => r.role);
}

/** Antes duplicada byte por byte en subscriptionManager.ts y
 * gamingTopupManager.ts — un solo lugar para no arreglar una copia y
 * olvidarse de la otra si cambia la regla de quién cuenta como admin. */
export async function isUserAdmin(userId: string | null): Promise<boolean> {
  if (!userId) return false;
  try {
    return (await fetchRoles(userId)).includes('admin');
  } catch (err) {
    console.error('[userRoles] isUserAdmin error:', err);
    return false;
  }
}

/** Antes duplicada byte por byte en subscriptions-helpers.ts — mismo
 * patrón que isUserAdmin de más arriba. */
export async function isUserReseller(userId: string | null): Promise<boolean> {
  if (!userId) return false;
  try {
    return (await fetchRoles(userId)).includes('reseller');
  } catch (err) {
    console.error('[userRoles] isUserReseller error:', err);
    return false;
  }
}
