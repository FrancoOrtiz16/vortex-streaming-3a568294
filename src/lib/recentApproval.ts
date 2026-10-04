/**
 * Marca temporal "Aprobado" / "Renovado" en el panel de Suscripciones, para
 * que el admin vea qué suscripciones acaba de aprobar y les ajuste las
 * credenciales. No se guarda en ninguna columna: sale de la fila
 * 'approved' que approvePayment (orderService.ts) ya inserta en
 * payment_history, con su is_renewal y created_at, y desaparece sola cuando
 * esa aprobación tiene más de RECENT_APPROVAL_HOURS.
 */
export const RECENT_APPROVAL_HOURS = 24;

/** Valor de `source` que approvePayment deja en payment_history.notes. */
export const APPROVE_PAYMENT_NOTES_SOURCE = 'approvePayment';

export interface RecentApproval {
  kind: 'approved' | 'renewed';
  /** created_at de la fila de payment_history (momento de la aprobación). */
  at: string;
}

export function recentApprovalSinceISO(now: number = Date.now()): string {
  return new Date(now - RECENT_APPROVAL_HOURS * 60 * 60 * 1000).toISOString();
}

export function isRecentApproval(approval: RecentApproval | null | undefined, now: number = Date.now()): approval is RecentApproval {
  if (!approval) return false;
  const at = new Date(approval.at).getTime();
  return Number.isFinite(at) && now - at < RECENT_APPROVAL_HOURS * 60 * 60 * 1000;
}
