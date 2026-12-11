/** Duración de la marca de aprobación que comparten Administración y Soporte. */
export const RECENT_APPROVAL_HOURS = 24;
export const RECENT_APPROVAL_MS = RECENT_APPROVAL_HOURS * 60 * 60 * 1000;

/** Valor de `source` que approvePayment deja en payment_history.notes. */
export const APPROVE_PAYMENT_NOTES_SOURCE = 'approvePayment';

export interface RecentApproval {
  kind: 'approved' | 'renewed';
  /** Fecha registrada de aprobación del pago. */
  at: string;
}

export function recentApprovalSinceISO(now: number = Date.now()): string {
  return new Date(now - RECENT_APPROVAL_MS).toISOString();
}

export function isRecentApproval(approval: RecentApproval | null | undefined, now: number = Date.now()): approval is RecentApproval {
  if (!approval) return false;
  const at = new Date(approval.at).getTime();
  return Number.isFinite(at) && now - at < RECENT_APPROVAL_MS;
}
