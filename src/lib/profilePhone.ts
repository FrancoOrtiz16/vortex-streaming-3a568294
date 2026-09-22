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

/** Limpia lo que se escribe en el input de dígitos: saca cualquier letra u
 * otro carácter no numérico y, si el país elegido es Venezuela, saca el 0
 * inicial del prefijo de operadora (ej. "0424..." -> "424...") porque ese 0
 * no va cuando el número lleva el código de país +58 adelante. Reusar esto
 * en cada `onChange` de dígitos y también al cambiar de país, para que no
 * quede un input con la validación vieja y otro con la nueva. */
export function sanitizePhoneDigitsInput(rawValue: string, countryCode: string): string {
  let digits = rawValue.replace(/\D/g, '');
  if (countryCode === '+58') {
    digits = digits.replace(/^0+/, '');
  }
  return digits;
}

/** Divide un teléfono completo (ej. "+584121234567") en prefijo de país +
 * dígitos nacionales, para precargar el selector de país + input de dígitos.
 * Si no matchea ningún prefijo conocido, cae a Venezuela con todos los
 * dígitos como número nacional. */
export function parsePhoneParts(fullPhone: string | null | undefined): { countryCode: string; digits: string } {
  const value = (fullPhone || '').trim();
  if (!value) return { countryCode: '+58', digits: '' };

  const sortedCodes = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length);
  const match = sortedCodes.find((c) => value.startsWith(c.code));
  if (match) {
    return { countryCode: match.code, digits: sanitizePhoneDigitsInput(value.slice(match.code.length), match.code) };
  }

  // Números viejos guardados SIN el "+" adelante (ej. "584121234567"): el
  // validador anterior los aceptaba. Sin este caso el prefijo quedaba dentro
  // de los dígitos y al guardar de nuevo se duplicaba ("+58584121234567").
  const onlyDigits = value.replace(/\D/g, '');
  const digitMatch = sortedCodes.find((c) => {
    const bare = c.code.slice(1);
    return onlyDigits.length > bare.length && onlyDigits.startsWith(bare);
  });
  if (digitMatch) {
    const bare = digitMatch.code.slice(1);
    return {
      countryCode: digitMatch.code,
      digits: sanitizePhoneDigitsInput(onlyDigits.slice(bare.length), digitMatch.code),
    };
  }

  return { countryCode: '+58', digits: sanitizePhoneDigitsInput(value, '+58') };
}

/** Única fuente de verdad para "¿es un número de WhatsApp válido?" — el
 * número es obligatorio en todos los flujos (checkout y perfil), así que
 * un string vacío nunca es válido. Reusar esto en vez de reglas propias por
 * pantalla, que quedaban desincronizadas (una exigía el número, la otra lo
 * dejaba en blanco). */
export function validateWhatsAppDigits(digits: string): string | null {
  const cleaned = digits.replace(/\D/g, '');
  if (!cleaned) return 'Ingresa tu número de WhatsApp.';
  if (cleaned.length < 7) return 'Ingresa un número válido.';
  return null;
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
