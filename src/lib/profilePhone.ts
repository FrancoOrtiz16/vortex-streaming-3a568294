import { supabase } from '@/integrations/supabase/client';

export const COUNTRY_CODES = [
  { code: '+58', flag: '🇻🇪', label: 'Venezuela' },
  { code: '+57', flag: '🇨🇴', label: 'Colombia' },
  { code: '+51', flag: '🇵🇪', label: 'Perú' },
  { code: '+56', flag: '🇨🇱', label: 'Chile' },
  { code: '+54', flag: '🇦🇷', label: 'Argentina' },
  { code: '+593', flag: '🇪🇨', label: 'Ecuador' },
  { code: '+52', flag: '🇲🇽', label: 'México' },
  { code: '+34', flag: '🇪🇸', label: 'España' },
  { code: '+1', flag: '🇺🇸', label: 'Estados Unidos' },
  { code: '+507', flag: '🇵🇦', label: 'Panamá' },
];

/**
 * Detecta que una columna todavía no existe en la base real — cubre tanto el
 * error de PostgREST al insertar/actualizar (PGRST204, "no encontrada en el
 * schema cache") como el error crudo de Postgres al hacer select de una
 * columna inexistente (42703, "column ... does not exist"). Útil mientras
 * una migración nueva está escrita en el código pero aún no se corrió a mano
 * en el editor SQL de Supabase (ver MIGRATIONS_HISTORY.md).
 */
export function isSchemaCacheMissingColumnError(error: any) {
  if (!error) return false;
  const message = String(error.message || error.msg || error.messageText || '');
  return (
    message.includes('Could not find the') ||
    message.includes('schema cache') ||
    message.includes('PGRST204') ||
    error.code === '42703' ||
    message.includes('does not exist')
  );
}

/** Trae la fila completa de `profiles` de una sola vez — reusar esto en vez
 * de un `select` propio más `fetchProfileWhatsAppPhone` por separado, que
 * hace exactamente el mismo `select('*')` por dentro una segunda vez. */
export async function fetchProfileRecord(userId: string) {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('user_id', userId)
    .limit(1)
    .single();

  return { data: data as Record<string, any> | null, error };
}

export async function fetchProfileWhatsAppPhone(userId: string) {
  if (!userId) return null;

  const { data, error } = await fetchProfileRecord(userId);
  if (error) {
    console.warn('[profilePhone] Error fetching profile record', error);
    return null;
  }

  if (!data) {
    return null;
  }

  return data.phone ?? data.profile_phone ?? null;
}

export async function saveProfileWhatsAppPhone(userId: string, phoneValue: string) {
  if (!userId) {
    return { data: null, error: { message: 'Usuario no válido' } };
  }

  const sanitizedPhone = phoneValue ? phoneValue : null;
  const tryPayloads = [
    { phone: sanitizedPhone },
    { profile_phone: sanitizedPhone },
  ];

  for (const payload of tryPayloads) {
    const { error, data } = await supabase
      .from('profiles')
      .update(payload)
      .eq('user_id', userId);

    if (!error) {
      return { data, error: null };
    }

    if (!isSchemaCacheMissingColumnError(error)) {
      return { data: null, error };
    }
  }

  return { data: null, error: { message: 'No se pudo guardar el número de WhatsApp' } };
}
