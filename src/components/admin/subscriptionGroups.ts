import { getDaysUntilExpiry, isFrozenSubscriptionStatus } from '@/lib/trafficLightUtils';
import type { ServiceRowData } from '@/types/serviceRowData';
import type { UserGroup } from './UserSubscriptionGroupComponent';

export type SubscriptionFilter = 'all' | 'pending' | 'dueSoon' | 'expired' | 'cancelled' | 'waitingReplacement';
export type SubscriptionSort = 'soon' | 'name' | 'count';

function getInitials(label: string) {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'US';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

export function groupSubscriptionRows(rows: ServiceRowData[], sortBy: SubscriptionSort, preserveGroupOrder = false): UserGroup[] {
  const isActiveSubscription = (status?: string | null) => status === 'active' || status === 'confirmed';
  // Agrupar en un solo paso (antes se recorría `filtered` completo una
  // vez por usuario único vía .filter(), O(n·usuarios) — con la tabla de
  // suscripciones creciendo, cada tecla tipeada en el buscador se pone
  // más lento sin necesidad).
  const groups = new Map<string, Omit<UserGroup, 'activeSubscriptionCount' | 'anyExpiringSoon' | 'initials' | 'soonestDays' | 'pendingCount'>>();

  rows.forEach((row) => {
    const existing = groups.get(row.user_id);
    if (existing) {
      existing.subscriptions.push(row);
      return;
    }
    groups.set(row.user_id, {
      user_id: row.user_id,
      display_name: row.profile_display_name || row.client_label,
      email: row.profile_email ?? null,
      subscriptions: [row],
    });
  });

  // Días al vencimiento de una suscripción que todavía cuenta (no
  // expirada, cancelada ni congelada); null si no aplica.
  const liveDays = (sub: ServiceRowData) => {
    if (sub.status === 'expired' || sub.status === 'cancelled') return null;
    if (isFrozenSubscriptionStatus(sub.status) || !sub.next_renewal) return null;
    return getDaysUntilExpiry(sub.next_renewal);
  };
  const isPendingSub = (sub: ServiceRowData) => sub.status === 'pending_approval' || sub.status === 'procesando_credenciales';

  const list = Array.from(groups.values()).map((group) => {
    // Dentro de cada cliente: pagos por aprobar, luego lo que vence antes.
    const subscriptions = [...group.subscriptions].sort((a, b) => {
      const pa = isPendingSub(a) ? 0 : 1;
      const pb = isPendingSub(b) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      const da = liveDays(a) ?? 1e9;
      const db = liveDays(b) ?? 1e9;
      if (da !== db) return da - db;
      return (a.service_name || '').localeCompare(b.service_name || '');
    });
    const activeSubscriptionCount = subscriptions.filter((sub) => isActiveSubscription(sub.status)).length;
    const dayValues = subscriptions.map(liveDays).filter((d): d is number => d !== null);
    const soonestDays = dayValues.length > 0 ? Math.min(...dayValues) : null;
    const pendingCount = subscriptions.filter(isPendingSub).length;
    const anyExpiringSoon = subscriptions.some((sub) => {
      if (sub.status === 'expired' || sub.status === 'cancelled') return false;
      if (!sub.next_renewal) return false;
      const days = getDaysUntilExpiry(sub.next_renewal);
      return days !== null && days <= 5;
    });
    return {
      ...group,
      subscriptions,
      activeSubscriptionCount,
      anyExpiringSoon,
      initials: getInitials(group.display_name),
      soonestDays,
      pendingCount,
    };
  });

  if (preserveGroupOrder) return list;
  return list.sort((a, b) => {
    if (sortBy === 'name') return a.display_name.localeCompare(b.display_name);
    if (sortBy === 'count') {
      if (b.subscriptions.length !== a.subscriptions.length) return b.subscriptions.length - a.subscriptions.length;
      return a.display_name.localeCompare(b.display_name);
    }
    // 'soon': primero quien tiene pagos por aprobar, después el vencimiento
    // más cercano; sin fecha al final.
    if ((b.pendingCount > 0 ? 1 : 0) !== (a.pendingCount > 0 ? 1 : 0)) return (b.pendingCount > 0 ? 1 : 0) - (a.pendingCount > 0 ? 1 : 0);
    const da = a.soonestDays ?? 1e9;
    const db = b.soonestDays ?? 1e9;
    if (da !== db) return da - db;
    return a.display_name.localeCompare(b.display_name);
  });
}
