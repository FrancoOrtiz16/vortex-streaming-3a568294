import { getDaysUntilExpiry, isFrozenSubscriptionStatus, parseUTCDate } from '@/lib/trafficLightUtils';

export type ResellerSubscription = {
  id: string;
  service_id: string | null;
  service_name: string;
  status: string;
  next_renewal: string | null;
  last_renewal?: string | null;
  created_at?: string | null;
  duration_days?: number | null;
  profile_name: string | null;
  profile_pin: string | null;
  client_phone: string | null;
  credential_email: string | null;
  credential_password: string | null;
  /** Precio de reseller: lo que el reseller le paga a la plataforma. */
  custom_price: number | null;
  /** Precio al que el reseller le vendió a su cliente. */
  reseller_sale_price: number | null;
};

/** Credencial de un servicio dentro de un combo (ver combo_subscription_items / get_combo_items_credentials). */
export type ComboCredentialItem = {
  id: string;
  service_name: string;
  credential_email: string | null;
  credential_password: string | null;
  profile_name: string | null;
  profile_pin: string | null;
};

export type ResellerFilter = 'all' | 'dueSoon' | 'pending' | 'expired' | 'cancelled';

/** Estados que la plataforma considera una suscripción viva. */
export const ACTIVE_STATUSES = new Set(['active', 'confirmed']);

/** Estados que representan un pago/credencial aún sin confirmar. */
export const PENDING_STATUSES = new Set(['pending', 'pending_approval', 'procesando_credenciales']);

export const isActiveStatus = (status?: string | null) => !!status && ACTIVE_STATUSES.has(status);
export const isPendingStatus = (status?: string | null) => !!status && PENDING_STATUSES.has(status);

/** Días hasta el vencimiento, o null si el estado congela la fecha. */
export const daysLeftFor = (sub: Pick<ResellerSubscription, 'status' | 'next_renewal'>): number | null => {
  if (isFrozenSubscriptionStatus(sub.status) || !sub.next_renewal) return null;
  const days = getDaysUntilExpiry(sub.next_renewal);
  return Number.isFinite(days) ? days : null;
};

/** Activa y venciendo dentro de los próximos 7 días (incluye vencidas de hoy). */
export const isDueSoon = (sub: Pick<ResellerSubscription, 'status' | 'next_renewal'>) => {
  if (!isActiveStatus(sub.status)) return false;
  const days = daysLeftFor(sub);
  return days !== null && days <= 7;
};

export const STATUS_LABELS: Record<string, string> = {
  active: 'Activo',
  confirmed: 'Activo',
  pending: 'Pendiente',
  pending_approval: 'Pago pendiente',
  procesando_credenciales: 'Procesando credenciales',
  esperando_reposicion: 'Esperando reposición',
  expired: 'Expirado',
  cancelled: 'Cancelado',
};

export const statusLabel = (status?: string | null) =>
  (status && STATUS_LABELS[status]) || status?.replace(/_/g, ' ') || 'Desconocido';

/** Píldoras de estado — mismos tonos que la barra de filtros. */
export const statusPillClasses = (status?: string | null) => {
  if (isActiveStatus(status)) return 'bg-[#0f2a1a] border-[#22C55E]/60 text-[#4ADE80]';
  if (isPendingStatus(status)) return 'bg-[#0f1f3a] border-[#3B82F6]/60 text-[#60A5FA]';
  if (status === 'esperando_reposicion') return 'bg-[#332411] border-[#F59E0B]/60 text-[#FBBF24]';
  if (status === 'expired') return 'bg-[#331013] border-[#EF4444]/60 text-[#F87171]';
  if (status === 'cancelled') return 'bg-[#2a0d10] border-[#b91c1c]/60 text-[#e59090]';
  return 'bg-white/5 border-white/10 text-slate-300';
};

/** Semáforo de días restantes. */
export const daysPillClasses = (days: number | null) => {
  if (days === null) return 'bg-white/5 border-white/10 text-slate-400';
  if (days < 0) return 'bg-[#331013] border-[#EF4444]/60 text-[#F87171]';
  if (days <= 3) return 'bg-[#3d2b12] border-[#F59E0B]/60 text-[#FBBF24]';
  if (days <= 7) return 'bg-[#332411] border-[#F59E0B]/40 text-[#f0c37a]';
  return 'bg-[#0f2a1a] border-[#22C55E]/40 text-[#4ADE80]';
};

export const daysLabel = (days: number | null) => {
  if (days === null) return 'Sin fecha';
  if (days < 0) return `Vencido hace ${Math.abs(days)}d`;
  if (days === 0) return 'Vence hoy';
  if (days === 1) return 'Vence mañana';
  return `${days} días`;
};

export const formatDate = (value?: string | null) => {
  if (!value) return '—';
  try {
    const parsed = parseUTCDate(value);
    if (Number.isNaN(parsed.getTime())) return '—';
    return `${String(parsed.getUTCDate()).padStart(2, '0')}/${String(parsed.getUTCMonth() + 1).padStart(2, '0')}/${parsed.getUTCFullYear()}`;
  } catch {
    return '—';
  }
};

export const formatDateLong = (value?: string | null) => {
  if (!value) return '—';
  try {
    const parsed = parseUTCDate(value);
    if (Number.isNaN(parsed.getTime())) return '—';
    return new Intl.DateTimeFormat('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(parsed);
  } catch {
    return '—';
  }
};

export const formatMoney = (value: number) =>
  `$${Math.abs(value).toFixed(2)}`;

export const formatSignedMoney = (value: number) => {
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toFixed(2)}`;
};

/** Iniciales del cliente para el avatar del grupo: 1 letra si es un solo nombre. */
export const getInitials = (label: string) => {
  const words = (label || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0][0].toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
};

const AVATAR_PALETTE = ['#2F6FED', '#8B5CF6', '#EF4444', '#F59E0B', '#22C55E', '#06B6D4'];

export const getAvatarColor = (seed: string) => {
  const sum = Array.from(seed || '').reduce((acc, char) => acc + char.charCodeAt(0), 0);
  return AVATAR_PALETTE[sum % AVATAR_PALETTE.length];
};

/** Color de marca por servicio para el cuadrito con la inicial. */
export const getServiceAccent = (serviceName?: string | null) => {
  const key = String(serviceName || '').toLowerCase();
  if (key.includes('netflix')) return '#E50914';
  if (key.includes('disney')) return '#0063E5';
  if (key.includes('spotify')) return '#1DB954';
  if (key.includes('hbo') || key.includes('max')) return '#8B5CF6';
  if (key.includes('prime') || key.includes('amazon')) return '#00A8E0';
  if (key.includes('paramount')) return '#0066CC';
  if (key.includes('crunchyroll')) return '#F47521';
  if (key.includes('vix')) return '#F0B323';
  if (key.includes('youtube')) return '#FF0000';
  if (key.includes('apple')) return '#94A3B8';
  if (key.includes('canva')) return '#00C4CC';
  if (key.includes('combo') || key.includes('paquete')) return '#F59E0B';
  return '#2F6FED';
};

/** Enmascara el correo de acceso en el listado (se ve completo al expandir). */
export const maskEmail = (email?: string | null) => {
  if (!email) return 'Sin correo';
  const [rawUser, domain] = email.split('@');
  if (!domain) return email;
  const visible = rawUser.slice(0, 2);
  return `${visible}${'•'.repeat(Math.max(3, Math.min(rawUser.length - 2, 6)))}@${domain}`;
};

export const normalizeWhatsAppPhone = (raw: string) => {
  let phone = raw.replace(/[\s\-().+]/g, '');
  if (phone.startsWith('04') || phone.startsWith('02')) phone = `58${phone.slice(1)}`;
  if (phone.startsWith('4') && phone.length === 10) phone = `58${phone}`;
  return phone;
};

export const isValidWhatsAppFormat = (phone: string) => /^\+[1-9]\d{7,14}$/.test(phone.trim());

/**
 * Costo del reseller para una suscripción: lo que le pagó a la plataforma.
 * Prioriza el precio congelado en la suscripción (custom_price) y cae al
 * precio de reseller vigente del servicio.
 */
export const getResellerCost = (
  sub: Pick<ResellerSubscription, 'custom_price' | 'service_id'>,
  resellerPriceByService: Record<string, number>,
): number | null => {
  if (sub.custom_price !== null && sub.custom_price !== undefined && Number.isFinite(Number(sub.custom_price))) {
    return Number(sub.custom_price);
  }
  if (sub.service_id && resellerPriceByService[sub.service_id] !== undefined) {
    return resellerPriceByService[sub.service_id];
  }
  return null;
};

/** Ganancia del reseller: su precio de venta menos su costo. */
export const getResellerProfit = (
  salePrice: number | null,
  cost: number | null,
): number | null => {
  if (salePrice === null || cost === null) return null;
  return salePrice - cost;
};

export const parsePriceInput = (value: string): number | null => {
  const normalized = value.replace(',', '.').trim();
  if (normalized === '') return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100) / 100;
};
