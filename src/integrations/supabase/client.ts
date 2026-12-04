import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { brokeredPreviewStorage } from './previewAuthStorage';
import { wrapSupabaseClientForPreview } from './previewWriteGuard';
import { isLovablePreviewEnvironment } from '@/lib/lovablePreview';

// ⚠️ Credenciales fijas del proyecto Lovable Cloud.
// Las env vars VITE_SUPABASE_* NO se inyectan en el build de producción de Lovable,
// así que usarlas aquí causa `Invalid supabaseUrl` y bloquea el montaje de React.
const envSupabaseUrl = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const envSupabaseKey = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

const isValidHttpUrl = (value?: string) => {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

const hasValidSupabaseKey = (value?: string) => {
  return typeof value === 'string' && value.trim().length > 20;
};

export const supabaseIsConfigured = isValidHttpUrl(envSupabaseUrl) && hasValidSupabaseKey(envSupabaseKey);

const SUPABASE_URL = supabaseIsConfigured ? envSupabaseUrl : 'https://invalid.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = supabaseIsConfigured ? envSupabaseKey : 'invalid';
export const supabaseFunctionsUrl = `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1`;

if (!supabaseIsConfigured) {
  console.error('[Supabase] Configuración incompleta o inválida. Revisa VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.');
}

const rawSupabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: brokeredPreviewStorage(),
    persistSession: true,
    autoRefreshToken: true,
  },
});

// En preview de Lovable no hay una base separada de producción (ver
// previewWriteGuard.ts). El bloqueo de escrituras en preview está APAGADO
// a pedido del dueño (2026-11-08): todo lo que se haga en la vista previa
// (compras, aprobaciones, ediciones del admin) se guarda en la base de
// producción. Para volver a bloquearlo, poner esto en true.
export const PREVIEW_WRITE_GUARD_ENABLED = false;

export const supabase = PREVIEW_WRITE_GUARD_ENABLED && isLovablePreviewEnvironment()
  ? wrapSupabaseClientForPreview(rawSupabase)
  : rawSupabase;
