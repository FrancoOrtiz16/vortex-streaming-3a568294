import { supabase } from '@/integrations/supabase/client';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { PLAN_TYPE_TO_DAYS } from '@/lib/durationManager';

/**
 * Tiempos de renovación que el cliente puede elegir en el carrito para una
 * suscripción existente. Siempre se ofrecen RENEWAL_DURATION_DAYS (15 días,
 * 1 mes, 3 y 6 meses, 1 año, 18 meses) más el plan de la suscripción.
 * Precio de cada tiempo:
 *
 * - Si el catálogo ya tiene un servicio con ese plan_type para el MISMO
 *   producto, su precio vigente — nunca se inventa uno. "Mismo producto" =
 *   mismo group_name, account_type y tier_name (la familia que agrupan
 *   ProductCard y el cambio de plan del admin) o el mismo nombre. Cuenta
 *   aunque esa variante no esté disponible para compras nuevas: para
 *   renovar no hace falta stock, y su precio sigue siendo el configurado.
 * - Solo si no existe, proporcional al plan de la suscripción: precio del
 *   plan / días del plan × días elegidos (ver proportionalRenewalPrice).
 *
 * Los triggers validate_order_total y validate_payment_amount aplican la
 * misma regla (supabase/migrations/20261004020000_renewal_plan_choice.sql)
 * y approvePayment suma los días elegidos. Si el cliente no elige nada, se
 * renueva con el plan de su suscripción (su plan_type), como siempre.
 *
 * Las compras nuevas usan las mismas opciones (PlanDurationSelector), solo
 * las de más tiempo que el plan: el cliente compra su plan con días por
 * adelantado. Igual que al renovar, la suscripción conserva su plan
 * (service_id / plan_type) y solo suma los días elegidos
 * (subscriptions.purchase_days, ver 20261031000000_purchase_plan_choice.sql);
 * la variante del catálogo, si existe, solo pone el precio.
 */
export const RENEWAL_DURATION_DAYS = [15, 30, 90, 180, 365, 540] as const;

export interface RenewalPlanOption {
  durationDays: number;
  /** Servicio cuyo precio se usa: la variante del catálogo, o el plan de la suscripción si es proporcional. */
  serviceId: string;
  name: string;
  /** services.price del servicio de arriba (sin precio de reseller aplicado). */
  servicePrice: number;
  servicePromoRegularPrice: number | null;
  /** Días del servicio de arriba: el precio final es servicePrice / serviceDays × durationDays. */
  serviceDays: number;
  /** true si ese tiempo no existe en el catálogo y se cobra proporcional al plan. */
  proportional: boolean;
  /** true para el plan de la suscripción (opción por defecto). */
  isDefault: boolean;
}

type ServiceRow = {
  id: string;
  name: string;
  price: number | string | null;
  promo_regular_price?: number | string | null;
  plan_type: string | null;
  duration_days: number | null;
  group_name: string | null;
  account_type: string | null;
  tier_name: string | null;
  is_available: boolean | null;
  is_renewable?: boolean | null;
  is_upcoming?: boolean | null;
};

const SERVICE_COLUMNS =
  'id, name, price, promo_regular_price, plan_type, duration_days, group_name, account_type, tier_name, is_available, is_renewable, is_upcoming';
const SERVICE_COLUMNS_FALLBACK =
  'id, name, price, plan_type, duration_days, group_name, account_type, tier_name, is_available, is_renewable, is_upcoming';

export function planTypeToRenewalDays(planType: string | null | undefined, fallbackDays?: number | null): number | null {
  if (planType && Object.prototype.hasOwnProperty.call(PLAN_TYPE_TO_DAYS, planType)) {
    return PLAN_TYPE_TO_DAYS[planType];
  }
  return fallbackDays && fallbackDays > 0 ? fallbackDays : null;
}

/**
 * Precio de `durationDays` a partir del precio de un servicio de
 * `serviceDays` días, redondeado a centavos. Misma cuenta que hacen los
 * triggers (round(unit / días del plan × días, 2)).
 */
export function proportionalRenewalPrice(unitPrice: number, serviceDays: number, durationDays: number): number {
  if (!(serviceDays > 0) || serviceDays === durationDays) return unitPrice;
  return Math.round((unitPrice / serviceDays) * durationDays * 100) / 100;
}

async function selectServices(build: (columns: string) => PromiseLike<{ data: unknown; error: unknown }>) {
  let { data, error } = await build(SERVICE_COLUMNS);
  // promo_regular_price puede no existir si esa migración no se corrió.
  if (error && isSchemaCacheMissingColumnError(error)) {
    ({ data, error } = await build(SERVICE_COLUMNS_FALLBACK));
  }
  if (error) throw error;
  return (data ?? []) as ServiceRow[];
}

const promoRegularOf = (row: ServiceRow) =>
  row.promo_regular_price === null || row.promo_regular_price === undefined ? null : Number(row.promo_regular_price);

/**
 * Opciones de renovación para la suscripción cuyo plan es
 * `defaultServiceId`, ordenadas por duración. Vacío si el plan no tiene
 * precio o duración reconocible (en ese caso no se ofrece elegir).
 */
export async function fetchRenewalPlanOptions(defaultServiceId: string): Promise<RenewalPlanOption[]> {
  const [current] = await selectServices((columns) =>
    supabase.from('services').select(columns as '*').eq('id', defaultServiceId).limit(1),
  );
  if (!current) return [];

  const currentDays = planTypeToRenewalDays(current.plan_type, current.duration_days);
  const currentPrice = Number(current.price ?? 0);
  if (!currentDays || !(currentPrice > 0)) return [];

  // Variantes del mismo producto en el catálogo, por duración: misma
  // familia (group_name + account_type + tier_name) o mismo nombre. Misma
  // regla que renewal_plan_variant() en la base
  // (20261004030000_renewal_uses_catalog_price.sql).
  const [familyRows, sameNameRows] = await Promise.all([
    current.group_name
      ? selectServices((columns) => {
          let query = supabase
            .from('services')
            .select(columns as '*')
            .eq('group_name', current.group_name as string)
            .neq('id', current.id);
          query = current.account_type ? query.eq('account_type', current.account_type) : query.is('account_type', null);
          query = current.tier_name ? query.eq('tier_name', current.tier_name) : query.is('tier_name', null);
          return query;
        })
      : Promise.resolve([] as ServiceRow[]),
    selectServices((columns) =>
      supabase.from('services').select(columns as '*').eq('name', current.name).neq('id', current.id),
    ),
  ]);

  // Si hubiera más de uno con el mismo tiempo: disponible antes que no
  // disponible, misma familia antes que mismo nombre, más barato primero —
  // el mismo orden que renewal_plan_variant() en la base.
  const familyIds = new Set(familyRows.map((row) => row.id));
  const candidates = [...familyRows, ...sameNameRows.filter((row) => !familyIds.has(row.id))]
    .filter((row) => row.is_upcoming !== true && Number(row.price ?? 0) > 0)
    .sort((a, b) =>
      Number(b.is_available === true) - Number(a.is_available === true)
      || Number(familyIds.has(b.id)) - Number(familyIds.has(a.id))
      || Number(a.price) - Number(b.price)
      || a.id.localeCompare(b.id));
  const siblingByDays = new Map<number, ServiceRow>();
  candidates.forEach((row) => {
    const days = planTypeToRenewalDays(row.plan_type, row.duration_days);
    if (days && !siblingByDays.has(days)) siblingByDays.set(days, row);
  });

  const allDays = Array.from(new Set<number>([...RENEWAL_DURATION_DAYS, currentDays])).sort((a, b) => a - b);

  return allDays.map((days): RenewalPlanOption => {
    if (days === currentDays) {
      return {
        durationDays: days,
        serviceId: current.id,
        name: current.name,
        servicePrice: currentPrice,
        servicePromoRegularPrice: promoRegularOf(current),
        serviceDays: currentDays,
        proportional: false,
        isDefault: true,
      };
    }
    const sibling = siblingByDays.get(days);
    if (sibling) {
      return {
        durationDays: days,
        serviceId: sibling.id,
        name: sibling.name,
        servicePrice: Number(sibling.price),
        servicePromoRegularPrice: promoRegularOf(sibling),
        serviceDays: days,
        proportional: false,
        isDefault: false,
      };
    }
    return {
      durationDays: days,
      serviceId: current.id,
      name: current.name,
      servicePrice: currentPrice,
      servicePromoRegularPrice: promoRegularOf(current),
      serviceDays: currentDays,
      proportional: true,
      isDefault: false,
    };
  });
}

let supportPromise: Promise<boolean> | null = null;

/**
 * true si la base ya tiene payment_history.renewal_service_id y
 * renewal_days (migración 20261004020000, que también actualiza los
 * triggers de precio). Sin esa migración, los triggers rechazarían un
 * tiempo distinto del plan, así que el selector no se muestra y la
 * renovación sigue igual que antes.
 */
export function isRenewalPlanChoiceSupported(): Promise<boolean> {
  if (!supportPromise) {
    supportPromise = (async () => {
      const { error } = await supabase
        .from('payment_history')
        .select('renewal_service_id, renewal_days' as 'id')
        .limit(1);
      if (error && isSchemaCacheMissingColumnError(error)) return false;
      return !error;
    })().catch(() => false);
  }
  return supportPromise;
}

let purchaseSupportPromise: Promise<boolean> | null = null;

/**
 * true si la base ya tiene subscriptions.purchase_days (migración
 * 20261031000000, que también actualiza los triggers de precio). Sin esa
 * migración, enforce_subscription_price_on_insert cobraría el plan entero
 * por cualquier tiempo, así que las compras nuevas no muestran el selector.
 */
export function isPurchasePlanChoiceSupported(): Promise<boolean> {
  if (!purchaseSupportPromise) {
    purchaseSupportPromise = (async () => {
      const { error } = await supabase
        .from('subscriptions')
        .select('purchase_days' as 'id')
        .limit(1);
      if (error && isSchemaCacheMissingColumnError(error)) return false;
      return !error;
    })().catch(() => false);
  }
  return purchaseSupportPromise;
}
