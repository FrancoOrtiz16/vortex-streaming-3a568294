/**
 * Traffic Light / Semáforo - Sistema de alertas por vencimiento
 * Determina el estado visual según días para vencimiento
 * Usando exclusivamente la zona horaria de Venezuela (UTC-4)
 */

export type TrafficLightStatus = 'green' | 'yellow' | 'red' | 'expired';

/**
 * Estatus de suscripción que congelan la fecha de vencimiento y se muestran
 * como estado informativo/neutro en el semáforo (sin cálculo de días).
 */
export const FROZEN_SUBSCRIPTION_STATUSES = new Set<string>([
  'pending_approval',
  'procesando_credenciales',
  'esperando_reposicion',
]);

export function isFrozenSubscriptionStatus(status?: string | null): boolean {
  return !!status && FROZEN_SUBSCRIPTION_STATUSES.has(status);
}

export interface TrafficLightConfig {
  greenThreshold: number;    // > X días = verde
  yellowThreshold: number;   // <= X días = amarillo
}

const DEFAULT_CONFIG: TrafficLightConfig = {
  greenThreshold: 4,         // Verde: 4 días o más
  yellowThreshold: 3,        // Amarillo: 1-3 días
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const parseUTCDate = (dateStr: string): Date => {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

export const getTodayUTC = (): Date => {
  // "Hoy" se define por la fecha local de Venezuela (UTC-4), no por UTC,
  // para que a partir de las 8PM VET no se adelante al día siguiente.
  const { year, month, day } = getVETDateParts(new Date());
  return new Date(Date.UTC(year, month - 1, day));
};

export const formatUTCDate = (value: string | Date | null | undefined): string => {
  if (!value) return '';

  const date = typeof value === 'string'
    ? parseUTCDate(value)
    : new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));

  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
};

/** Fecha larga en español (ej. "jueves, 10 de septiembre de 2026") para
 * mensajes al cliente — antes duplicada por separado en
 * resellerUtils.ts (formatDateLong) y EditSubscriptionModal.tsx
 * (formatExpiryDateLong), cada una con su propio parseo de fecha. */
export const formatUTCDateLong = (value: string | Date | null | undefined): string => {
  if (!value) return '';

  const date = typeof value === 'string'
    ? parseUTCDate(value)
    : new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));

  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
};

/**
 * Extrae la fecha local en Venezuela (sin hora) de un Date.
 */
export function getVETDateParts(date: Date): { year: number; month: number; day: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const parts = formatter.formatToParts(date).reduce(
    (acc, part) => ({ ...acc, [part.type]: part.value }),
    {} as Record<string, string>
  );

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
  };
}

/**
 * Devuelve el instante UTC que representa el inicio del día en Venezuela.
 */
export function getVETStartOfDay(date: Date = new Date()): Date {
  const { year, month, day } = getVETDateParts(date);
  return new Date(Date.UTC(year, month - 1, day, 4, 0, 0, 0));
}

/**
 * Suma días completos a una fecha en la zona horaria de Venezuela.
 */
export function addVETDays(date: Date, days: number): Date {
  return new Date(getVETStartOfDay(date).getTime() + days * MS_PER_DAY);
}

/**
 * Convierte un valor de input de tipo date (YYYY-MM-DD) a un ISO string fijado a medianoche en Venezuela.
 */
export function getVETDateInputISO(dateValue: string): string {
  const [yearStr, monthStr, dayStr] = dateValue.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (!year || !month || !day) {
    throw new Error('Fecha inválida');
  }

  return new Date(Date.UTC(year, month - 1, day, 4, 0, 0, 0)).toISOString();
}

/**
 * Devuelve una fecha en formato YYYY-MM-DD con base en la hora local de Venezuela.
 */
export function getVETDateString(date: Date = new Date()): string {
  const { year, month, day } = getVETDateParts(date);
  return [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
}

export function getDaysUntilExpiry(expiryDate: string | Date | null | undefined): number {
  if (!expiryDate) return -999;

  const expiry = typeof expiryDate === 'string'
    ? parseUTCDate(expiryDate)
    : new Date(Date.UTC(expiryDate.getUTCFullYear(), expiryDate.getUTCMonth(), expiryDate.getUTCDate()));

  if (Number.isNaN(expiry.getTime())) return -999;

  const today = getTodayUTC();
  const yearDiff = expiry.getUTCFullYear() - today.getUTCFullYear();
  if (yearDiff > 50) {
    return Infinity;
  }

  const diffTime = expiry.getTime() - today.getTime();
  return Math.ceil(diffTime / MS_PER_DAY);
}

export function getTrafficLightStatus(
  expiryDate: string | Date | null | undefined,
  config: Partial<TrafficLightConfig> = {},
): TrafficLightStatus {
  const mergedConfig = { ...DEFAULT_CONFIG, ...config };
  const daysLeft = getDaysUntilExpiry(expiryDate);

  // Logic:
  // - If daysLeft < 0 => red (more than 0 days have passed since expiry)
  // - If daysLeft === 0 => yellow (vuelve amarillo el día del vencimiento)
  // - If daysLeft >= mergedConfig.greenThreshold => green
  // - If daysLeft >= 1 => yellow
  // - fallback red

  if (daysLeft < 0) {
    return 'red'; // Vencido: pasado al menos un día desde la fecha
  }

  if (daysLeft === 0) {
    return 'yellow'; // Vence hoy -> mostrar amarillo
  }

  if (daysLeft >= mergedConfig.greenThreshold) {
    return 'green';
  }

  if (daysLeft >= 1) {
    return 'yellow';
  }

  return 'red';
}

export function getTrafficLightColor(status: TrafficLightStatus): string {
  switch (status) {
    case 'green':
      return 'bg-emerald-500/80 text-emerald-100';
    case 'yellow':
      return 'bg-amber-500/80 text-amber-100';
    case 'red':
      return 'bg-red-500/80 text-red-100';
    case 'expired':
      return 'bg-red-600/90 text-red-100';
    default:
      return 'bg-slate-500/50 text-slate-100';
  }
}

export function getTrafficLightInfo(status: TrafficLightStatus): {
  icon: string;
  label: string;
  tooltip: string;
} {
  switch (status) {
    case 'green':
      return {
        icon: '🟢',
        label: 'Activo',
        tooltip: 'Suscripción vigente - 4 días o más para vencimiento',
      };
    case 'yellow':
      return {
        icon: '🟡',
        label: 'Alerta',
        tooltip: 'Vencimiento próximo - 1 a 3 días restantes',
      };
    case 'red':
      return {
        icon: '🔴',
        label: 'Vencido',
        tooltip: 'Suscripción vencida - Renueva para recuperar acceso',
      };
    case 'expired':
      return {
        icon: '⚫',
        label: 'Vencido',
        tooltip: 'Suscripción vencida - Renueva para recuperar acceso',
      };
    default:
      return {
        icon: '⚪',
        label: 'Desconocido',
        tooltip: 'Estado no determinado',
      };
  }
}

export function getExpiryMessage(expiryDate: string | Date | null | undefined): string {
  const daysLeft = getDaysUntilExpiry(expiryDate);
  
  if (daysLeft < 0) {
    return `Vencido hace ${Math.abs(daysLeft)} día(s)`;
  }
  
  if (daysLeft === 0) {
    return 'Vence hoy';
  }
  
  if (daysLeft === 1) {
    return 'Vence mañana';
  }
  
  if (daysLeft <= 7) {
    return `Vence en ${daysLeft} día(s)`;
  }
  
  return `Vence en ${daysLeft} día(s)`;
}

/**
 * Minutos transcurridos desde la medianoche en la hora local de Venezuela (UTC-4).
 */
export function getVETTimeMinutes(date: Date = new Date()): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Caracas',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date).reduce(
    (acc, part) => ({ ...acc, [part.type]: part.value }),
    {} as Record<string, string>
  );

  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  return hour * 60 + minute;
}
