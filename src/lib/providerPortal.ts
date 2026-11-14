// Portal de proveedores: tipos y textos compartidos entre la página pública
// del proveedor (/proveedor/:token) y la bandeja de aprobación del admin
// (Admin → Proveedores). La lógica y las validaciones viven en la base:
// supabase/migrations/20261114000000_provider_portal.sql.

import { SITE_URL } from '../../routes.config.js';

export type ProviderSubmissionKind = 'new_product' | 'price_change' | 'promo' | 'combo' | 'stock';
export type ProviderSubmissionStatus = 'pending' | 'approved' | 'rejected';

export const PROVIDER_PORTAL_PATH = '/proveedor';

export const SUBMISSION_KIND_LABELS: Record<ProviderSubmissionKind, string> = {
  new_product: 'Producto nuevo',
  price_change: 'Cambio de precio',
  promo: 'Promoción',
  combo: 'Combo',
  stock: 'Stock disponible',
};

export const SUBMISSION_STATUS_LABELS: Record<ProviderSubmissionStatus, string> = {
  pending: 'Pendiente',
  approved: 'Aprobado',
  rejected: 'Rechazado',
};

export const SUBMISSION_STATUS_CLASSES: Record<ProviderSubmissionStatus, string> = {
  pending: 'border-amber-400/30 bg-amber-400/[0.08] text-amber-300',
  approved: 'border-emerald-400/30 bg-emerald-400/[0.08] text-emerald-400',
  rejected: 'border-red-400/30 bg-red-400/[0.08] text-red-300',
};

/** Enlace que se le comparte al proveedor. */
export function providerPortalUrl(token: string) {
  const origin = typeof window !== 'undefined' ? window.location.origin : SITE_URL;
  return `${origin}${PROVIDER_PORTAL_PATH}/${token}`;
}

/** "12 disponibles" / "Agotado" / "Sin informar". */
export function stockLabel(qty: number | null | undefined) {
  if (qty === null || qty === undefined) return 'Stock sin informar';
  if (qty === 0) return 'Agotado';
  return `${qty} disponible${qty === 1 ? '' : 's'}`;
}

export const formatUsd = (value: number | null | undefined) => `$${(Number(value) || 0).toFixed(2)}`;

export function formatShortDate(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "Sube $0.50" / "Baja $1.00" para un cambio de precio. */
export function priceChangeLabel(previous: number | null | undefined, next: number) {
  if (previous === null || previous === undefined) return '';
  const diff = Math.round((next - Number(previous)) * 100) / 100;
  if (diff === 0) return 'Sin cambio';
  return `${diff > 0 ? 'Sube' : 'Baja'} ${formatUsd(Math.abs(diff))}`;
}

/** Promoción vigente (las fechas vienen de providers.promo_*). */
export function isPromoActive(endsAt?: string | null, startsAt?: string | null) {
  if (!endsAt) return false;
  const now = Date.now();
  if (new Date(endsAt).getTime() <= now) return false;
  return !startsAt || new Date(startsAt).getTime() <= now;
}
