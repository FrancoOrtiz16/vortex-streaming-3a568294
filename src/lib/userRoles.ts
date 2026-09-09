import { supabase } from '@/integrations/supabase/client';

/** Antes duplicada byte por byte en subscriptionManager.ts y
 * gamingTopupManager.ts — un solo lugar para no arreglar una copia y
 * olvidarse de la otra si cambia la regla de quién cuenta como admin. */
export async function isUserAdmin(userId: string | null): Promise<boolean> {
  if (!userId) return false;
  try {
    const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', userId);
    if (error) return false;
    const roles = (data || []).map((r: { role: string }) => r.role);
    return roles.includes('admin');
  } catch (err) {
    console.error('[userRoles] isUserAdmin error:', err);
    return false;
  }
}
