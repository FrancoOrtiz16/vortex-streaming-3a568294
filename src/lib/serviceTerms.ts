import { supabase } from '@/integrations/supabase/client';

/**
 * Términos y condiciones propios de cada servicio (services.terms, ver
 * supabase/migrations/20261123000000_service_terms.sql). Fuente única para el
 * mensaje de credenciales (admin y resellers) y para lo que se muestra en la
 * web. Si un servicio no tiene texto propio se usa el texto por defecto que
 * antes estaba fijo en el mensaje.
 */

/** Texto por defecto (el que se mandaba antes en el mensaje de credenciales). */
export function defaultServiceTerms(serviceName: string, accountType?: string | null) {
  const name = (serviceName || '').toLowerCase();
  const type = (accountType || '').toLowerCase();
  const isFullAccount = type.includes('complet') || name.includes('cuenta completa') || name.includes('completa');
  if (name.includes('canva')) {
    return 'Entrar en su CORREO una vez aprobada la entrega y buscar el mensaje de invitación de Canva y darle en ‼ Únete a la clase ‼';
  }
  if (isFullAccount && name.includes('netflix')) {
    return '⚠️ La cuenta completa es únicamente para su hogar. No comparta la clave o el acceso a terceros ya que estaría incumpliendo los términos y condiciones. Si la cuenta sufre fallas o caídas por incumplir estos términos, la cuenta queda sin derecho a reembolso.';
  }
  return '⚠️ Por favor no compartir la clave de no cumplir se le ‼️suspenderá‼️ la cuenta sin derecho a reembolso, perfil extra solo permite la reproducción de un dispositivo a la vez';
}

/** Términos a usar para un servicio: los propios o, si no tiene, los por defecto. */
export function resolveServiceTerms(
  service: { name?: string | null; account_type?: string | null; terms?: string | null } | null | undefined,
  fallbackName = '',
) {
  const own = service?.terms?.trim();
  if (own) return own;
  return defaultServiceTerms(service?.name || fallbackName, service?.account_type);
}

/**
 * id → términos propios (sin los por defecto). Tolerante: si la columna aún
 * no existe (SQL sin correr) devuelve un mapa vacío y `available: false`.
 */
export async function fetchServiceTermsMap(ids?: string[]) {
  let query = supabase.from('services').select('id, terms' as never);
  if (ids && ids.length) query = query.in('id', ids);
  const { data, error } = await query;
  if (error) return { map: {} as Record<string, string | null>, available: false };
  const map: Record<string, string | null> = {};
  ((data as unknown as Array<{ id: string; terms: string | null }>) ?? []).forEach((row) => {
    map[row.id] = row.terms?.trim() || null;
  });
  return { map, available: true };
}

export type TermsServiceReference = {
  id?: string;
  service_id?: string | null;
  service_name: string;
};

type TermsServiceRow = {
  id: string;
  name: string;
  account_type: string | null;
  terms: string | null;
};

/** Fetch at send time: never substitute generic terms for a failed read. */
export async function fetchCredentialTerms(
  subscription: TermsServiceReference,
  comboItems: TermsServiceReference[] = [],
): Promise<string> {
  // Credential RPCs omit service_id; resolve combo item IDs via non-secret metadata.
  const unresolvedItems = comboItems.filter((item) => item.id && !item.service_id);
  const itemServiceIds = new Map<string, string | null>();
  if (unresolvedItems.length) {
    const { data, error } = await supabase.from('combo_subscription_items')
      .select('id, service_id').in('id', unresolvedItems.flatMap((item) => item.id ? [item.id] : []));
    if (error) throw error;
    for (const row of data ?? []) itemServiceIds.set(row.id, row.service_id);
  }
  const resolvedItems = comboItems.map((item) => ({
    ...item,
    service_id: item.service_id ?? (item.id ? itemServiceIds.get(item.id) : null),
  }));
  const references = [subscription, ...resolvedItems];
  const ids = [...new Set(references.flatMap((ref) => ref.service_id ? [ref.service_id] : []))];
  const names = [...new Set(references.map((ref) => ref.service_name).filter(Boolean))];
  const columns = 'id, name, account_type, terms';
  const results = await Promise.all([
    ...(ids.length ? [supabase.from('services').select(columns).in('id', ids)] : []),
    ...(names.length ? [supabase.from('services').select(columns).in('name', names)] : []),
  ]);
  const error = results.find((result) => result.error)?.error;
  if (error) throw error;
  const rows = results.flatMap((result) => (result.data ?? []) as unknown as TermsServiceRow[]);
  const findService = (ref: TermsServiceReference) =>
    rows.find((row) => row.id === ref.service_id)
    ?? rows.find((row) => row.name === ref.service_name);
  const service = findService(subscription);
  if (!comboItems.length) return resolveServiceTerms(service, subscription.service_name);

  const comboTerms = service?.terms?.trim();
  if (comboTerms) return comboTerms;

  // A combo without its own terms shares a single block of unique conditions.
  const blocks = new Map<string, string>();
  for (const item of resolvedItems) {
    const terms = resolveServiceTerms(findService(item), item.service_name);
    const key = terms.replace(/\s+/g, ' ');
    if (!blocks.has(key)) blocks.set(key, terms);
  }
  return [...blocks.values()].join('\n\n');
}
