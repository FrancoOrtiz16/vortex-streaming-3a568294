/**
 * durationManager.ts — Fuente única de verdad para lógica de duración.
 *
 * REGLAS:
 * - Toda duración se deriva del plan_type del servicio en el catálogo.
 * - Nunca hardcodear días en otros archivos.
 * - calculateNextRenewal es la ÚNICA función que calcula fechas de renovación.
 * - isFirstApproval se determina por last_renewal === null, no por "marcadores".
 */

import { getVETDateParts } from './trafficLightUtils';

/** Mapa de plan_type → días. Agregar aquí si se crea un nuevo tipo de plan. */
export const PLAN_TYPE_TO_DAYS: Record<string, number> = {
  '15 días': 15,
  '15 Días': 15,
  '1 Mes': 30,
  '2 Meses': 60,
  '3 Meses': 90,
  '6 Meses': 180,
  '1 Año': 365,
  '18 Meses': 540,
};

/** Duración por defecto si plan_type no coincide con ningún valor del mapa */
export const DEFAULT_DURATION_DAYS = 30;

/**
 * Convierte un plan_type a días de duración.
 * Importar y usar esta función en cualquier lugar que necesite la duración.
 */
export function planTypeToDays(planType: string | null | undefined): number {
  if (!planType) return DEFAULT_DURATION_DAYS;
  return PLAN_TYPE_TO_DAYS[planType] ?? DEFAULT_DURATION_DAYS;
}

/**
 * Calcula la próxima fecha de renovación de una suscripción.
 *
 * Lógica:
 * - Primera aprobación (last_renewal === null): next_renewal = hoy + durationDays
 * - Renovación a tiempo: next_renewal = fechaExpiración + durationDays
 * - Renovación tardía: next_renewal = hoy + (durationDays - díasVencidos), mínimo 1 día
 *
 * @param isFirstApproval  true si last_renewal es null (primera aprobación)
 * @param currentExpiry    valor actual de next_renewal (solo para renovaciones)
 * @param durationDays     días del plan del servicio
 * @param approvalDate     fecha de aprobación (opcional, default: hoy UTC)
 */
export function calculateNextRenewal({
  isFirstApproval,
  currentExpiry,
  durationDays,
  approvalDate,
}: {
  isFirstApproval: boolean;
  currentExpiry: Date | null | undefined;
  durationDays: number;
  approvalDate?: Date;
}): Date {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  const base = approvalDate ?? new Date();
  const { year, month, day } = getVETDateParts(base);
  const todayUtc = new Date(Date.UTC(year, month - 1, day));

  const addUtcDays = (date: Date, days: number): Date =>
    new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days),
    );

  // Primera aprobación: siempre desde hoy
  if (isFirstApproval || !currentExpiry) {
    return addUtcDays(todayUtc, durationDays);
  }

  // Renovación: calcular desde la fecha de expiración actual
  const expiryUtc = new Date(
    Date.UTC(
      currentExpiry.getUTCFullYear(),
      currentExpiry.getUTCMonth(),
      currentExpiry.getUTCDate(),
    ),
  );

  const daysOverdue = Math.max(
    0,
    Math.floor((todayUtc.getTime() - expiryUtc.getTime()) / MS_PER_DAY),
  );

  if (daysOverdue > 0) {
    // Tardía: descontar días vencidos, mínimo 1 día
    return addUtcDays(todayUtc, Math.max(1, durationDays - daysOverdue));
  }

  // A tiempo: extender desde la fecha de expiración
  return addUtcDays(expiryUtc, durationDays);
}
