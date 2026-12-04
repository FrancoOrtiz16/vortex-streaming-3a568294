export interface CartProduct {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  badge?: string;
  renewal?: boolean;
  subscription_id?: string;
  unique_service_id?: string;
  renewal_note?: string;
  /** Renovaciones: tiempo elegido en el carrito (PlanDurationSelector),
   * cuando NO es el del plan de la suscripción. Viaja a
   * payment_history.renewal_days y a la línea del pedido; approvePayment
   * suma estos días. Sin valor = se renueva con el plan de la suscripción. */
  renewal_days?: number;
  /** Renovaciones: variante del catálogo con ese tiempo, si existe
   * (payment_history.renewal_service_id). Sin valor con renewal_days = se
   * cobra proporcional al plan de la suscripción. */
  renewal_service_id?: string;
  /** Renovaciones: días del servicio `id` cuyo precio se usa; el precio es
   * precio de `id` / renewal_service_days × renewal_days (ver
   * proportionalRenewalPrice), también al revalidar precios. */
  renewal_service_days?: number;
  /** Renovaciones: servicio del plan de la suscripción (la opción por
   * defecto del selector de tiempo, ver src/lib/renewalPlanOptions.ts). */
  renewal_default_service_id?: string;
  /** Compras nuevas: tiempo elegido en el carrito (PlanDurationSelector),
   * cuando es más que el plan. El plan sigue siendo `id` (la suscripción
   * conserva su plan_type) y solo dura estos días; viaja a
   * subscriptions.purchase_days. Sin valor = los días del plan. */
  purchase_days?: number;
  /** Compras nuevas: variante del catálogo con ese tiempo, si existe — solo
   * pone el precio. Sin valor con purchase_days = proporcional al plan. */
  purchase_service_id?: string;
  /** Compras nuevas: días del servicio cuyo precio se usa (purchase_service_id
   * o `id`); el precio es su precio / purchase_service_days × purchase_days
   * (ver proportionalRenewalPrice), también al revalidar precios. */
  purchase_service_days?: number;
  expires_at?: string;
  duration_days?: number;
  cart_key?: string;
  /** Recargas gaming: producto sin duración/vigencia, entregado a un Player ID externo. */
  product_type?: 'streaming' | 'gaming_topup';
  gaming_product_id?: string;
  /** Categoría del producto en gaming_products ('topup' | 'gift_card'), no confundir con `category` (arriba). */
  gaming_category?: string;
  player_id?: string;
  server_id?: string;
  email?: string;
  /** Contraseña que el cliente eligió escribir para este producto, cuando
   * el servicio tiene `requires_password` activo (ver ProductCard.tsx:
   * ensureAccountEmail). Igual que `email`, viaja en el ítem del carrito
   * hasta el checkout y se guarda cifrada en `subscriptions.requested_password`. */
  password?: string;
  /** Promoción de complemento aplicada a este ítem ("si lleva X, añade Y con
   * % off", ver src/lib/bundlePromotions.ts). `price` ya viene rebajado y
   * `base_price` guarda el precio sin promoción, para poder revalidarlo y
   * para decidir el mayor descuento frente a un código promocional. */
  bundle_promo_id?: string;
  bundle_promo_percentage?: number;
  /** Servicio que habilita la promoción: si sale del carrito, el descuento
   * deja de ser válido (el trigger validate_order_total lo exige) y el ítem
   * vuelve a su precio normal. */
  bundle_trigger_service_id?: string;
  base_price?: number;

}

import {
  loadCartItemsFromStorage,
  saveCartItemsToStorage,
  subscribeCartStorage,
  isCartItemExpired,
  getOrCreateGuestCartId,
  getExistingGuestCartId,
  clearGuestCartStorage,
} from '@/lib/cartPersistence';
import { supabase } from '@/integrations/supabase/client';
import { trackEvent } from '@/lib/analytics';
import {
  GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE,
  GAMING_COMMISSION_PERCENTAGE,
  isCommissionExemptGamingProduct,
} from '@/lib/gamingPricing';
import { releaseStockReservation } from '@/lib/shop/stockReservations';
import { getOwnerPendingDiscount } from '@/lib/promoCodes';
import { syncServicePromotions } from '@/lib/servicePricePromotions';
import { isSchemaCacheMissingColumnError } from '@/lib/profilePhone';
import { proportionalRenewalPrice } from '@/lib/renewalPlanOptions';
import { toast } from 'sonner';
import { isMaintenanceActive, MAINTENANCE_RENEWALS_ONLY_MESSAGE } from '@/lib/maintenanceStore';

export interface CartItem {
  product: CartProduct;
  quantity: number;
  /** Timestamp (ms) de cuándo se agregó; a los 30 minutos el item se quita
   * solo del carrito (ver isCartItemExpired en cartPersistence). */
  addedAt?: number;
}

let listeners: (() => void)[] = [];
let cartItems: CartItem[] = [];
let currentUserId: string | null = null;
let currentUserIsAdmin = false;
let currentUserIsReseller = false;
let unsubscribeStorage: (() => void) | null = null;

let cartVersion = 0;

function notify() {
  cartVersion++;
  listeners.forEach(l => l());
}

export interface CartDiscountSettings {
  /** Interruptor maestro (discount_active en app_settings): si está apagado,
   * NADIE recibe el descuento por cantidad, ni clientes normales ni
   * resellers. No afecta a los códigos promocionales/crédito acumulado,
   * que son una acción explícita del cliente, no el descuento automático. */
  active: boolean;
  /** El descuento por cantidad SIEMPRE aplica a clientes normales (mientras
   * `active` esté prendido); esta key (discount_enabled en app_settings)
   * solo decide si también aplica a resellers, que ya compran a su propio
   * precio configurado. */
  appliesToResellers: boolean;
  minItems: number;
  percentage: number;
}

// Valores por defecto: el comportamiento histórico (2+ items, 10% off,
// incluyendo resellers), hasta que se cargue la configuración real.
let discountSettings: CartDiscountSettings = { active: true, appliesToResellers: true, minItems: 2, percentage: 10 };

/**
 * Descuento por código promocional (20%/30% según cantidad, calculado en
 * vivo) o por crédito acumulado del dueño de un código (% fijo). Cuando hay
 * uno activo, REEMPLAZA el descuento por cantidad de arriba en vez de
 * sumarse — nunca aplican los dos al mismo tiempo.
 */
export type PromoOverride =
  | { type: 'code'; codeId: string }
  | { type: 'owner_credit'; percentage: number };

let promoOverride: PromoOverride | null = null;

export function setPromoOverride(override: PromoOverride | null) {
  promoOverride = override;
  notify();
}

export function getPromoOverride() {
  return promoOverride;
}

/**
 * Crédito acumulado del dueño de un código promocional (% que otros
 * canjearon a su favor, ver promo_codes_setup.sql: redeem_promo_code).
 * Vive acá (no en un hook local de CheckoutDialog) para que CUALQUIER
 * pantalla que use useCart() —el carrito, el checkout— vea exactamente el
 * mismo dato y la misma decisión, sin depender de si el diálogo de pago
 * llegó a abrirse (ese fue el bug real: antes solo se cargaba dentro de
 * CheckoutDialog, gateado por su prop `open`, así que /cart nunca lo veía).
 */
let ownerCreditPercentage = 0;
/** Deduplica llamadas CONCURRENTES a syncOwnerCredit (varios consumidores de
 * useCart() —Header, CartPage, etc.— montan al mismo tiempo y cada uno
 * dispara su propio initCartForUser) sin volverse un caché permanente: a
 * diferencia de un simple "ya cargué para este userId", esto sigue
 * refrescando en cada visita nueva a una pantalla, igual que hacía el fetch
 * separado que tenía ClientDashboard.tsx antes de centralizarse acá — un
 * caché de "una sola vez por sesión" habría dejado ver un saldo viejo (más
 * bajo) toda la sesión si alguien canjeaba el código mientras tanto. */
let ownerCreditFetchInFlight: Promise<void> | null = null;
/** 'pending' hasta que el cliente elige en el modal del carrito (o, como
 * red de seguridad, hasta que llega al checkout sin haber elegido — ver
 * CheckoutDialog/index.tsx). 'deferred' NO borra el saldo en la base, solo
 * evita que se use en esta compra. */
export type OwnerCreditDecision = 'pending' | 'applied' | 'deferred';
let ownerCreditDecision: OwnerCreditDecision = 'pending';

export function getOwnerCreditPercentage() { return ownerCreditPercentage; }
export function getOwnerCreditDecision() { return ownerCreditDecision; }
/** Para pantallas que solo quieren OFRECER aplicar/diferir el crédito (el
 * modal del carrito, el banner del checkout): un reseller puede ver su saldo
 * en /dashboard igual que cualquier usuario (es informativo, ver
 * getOwnerCreditPercentage), pero ofrecerle "aplicar ahora" no tiene sentido
 * — resolveActiveDiscount() ya lo ignora para resellers (compran a su
 * propio precio), así que el botón nunca cambiaría nada en su total. */
export function isCartUserReseller() { return currentUserIsReseller; }
export function isCartUserAdmin() { return currentUserIsAdmin; }

/**
 * Modo mantenimiento: true (y avisa) si esta acción de COMPRA NUEVA debe
 * frenarse. Se usa en el primer toque de cada flujo de compra (tarjeta del
 * producto, recargas) para no hacer pasar al cliente por los pasos y
 * bloquearlo al final. Las renovaciones no lo llaman.
 */
export function blockedByMaintenance(): boolean {
  if (!isMaintenanceActive() || currentUserIsAdmin) return false;
  toast.error(MAINTENANCE_RENEWALS_ONLY_MESSAGE);
  return true;
}

async function syncOwnerCredit(userId: string) {
  if (ownerCreditFetchInFlight) return ownerCreditFetchInFlight;
  ownerCreditFetchInFlight = (async () => {
    try {
      const pct = await getOwnerPendingDiscount(userId);
      if (currentUserId !== userId) return; // el usuario cambió mientras esperaba la respuesta
      ownerCreditPercentage = pct;
      notify();
    } catch (error) {
      console.warn('[cartStore] Error cargando crédito acumulado del código:', error);
    } finally {
      ownerCreditFetchInFlight = null;
    }
  })();
  return ownerCreditFetchInFlight;
}

/** El cliente eligió aplicar su crédito acumulado a esta compra (desde el
 * modal del carrito, o el checkout como red de seguridad). Reemplaza
 * cualquier código aplicado a mano. */
export function applyOwnerCredit() {
  if (ownerCreditPercentage <= 0) return;
  ownerCreditDecision = 'applied';
  promoOverride = { type: 'owner_credit', percentage: ownerCreditPercentage };
  notify();
}

/** El cliente eligió dejar su crédito acumulado para otra compra: no se usa
 * ni se consume en esta, pero el saldo sigue intacto en su perfil. */
export function deferOwnerCredit() {
  ownerCreditDecision = 'deferred';
  if (promoOverride?.type === 'owner_credit') promoOverride = null;
  notify();
}

async function loadDiscountSettings() {
  const { data, error } = await supabase
    .from('app_settings' as any)
    .select('key, value')
    .in('key', ['discount_active', 'discount_enabled', 'discount_min_items', 'discount_percentage']);

  // Si esto falla (red, RLS, etc.) se cae a los defaults de más abajo sin
  // ningún aviso — ya pasó que una política RLS filtraba 'discount_active'
  // en silencio para clientes normales y el carrito quedaba mostrando
  // siempre el descuento activo, sin importar lo que configurara el admin.
  // Este log no arregla ese caso (el fetch "funciona", solo devuelve menos
  // filas), pero si vuelve a fallar por otro motivo, al menos queda rastro.
  if (error) {
    console.warn('[cartStore] Error cargando configuración de descuento:', error);
  }

  const byKey: Record<string, string> = {};
  ((data as any[] | null) ?? []).forEach(row => { byKey[row.key] = row.value; });

  const percentage = Number(byKey.discount_percentage ?? 10);
  discountSettings = {
    active: byKey.discount_active !== undefined ? String(byKey.discount_active).toLowerCase() === 'true' : true,
    appliesToResellers: byKey.discount_enabled !== undefined ? String(byKey.discount_enabled).toLowerCase() === 'true' : true,
    minItems: Number(byKey.discount_min_items ?? 2) || 2,
    percentage: Number.isFinite(percentage) && percentage >= 0 && percentage <= 100 ? percentage : 10,
  };
  notify();
}

if (typeof window !== 'undefined') {
  void loadDiscountSettings();

  supabase
    .channel('cart_discount_settings')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, () => {
      void loadDiscountSettings();
    })
    .subscribe();
}

// Refleja el carrito en Supabase para poder verlo desde el admin ("carritos
// sin completar"), tanto de clientes logueados como de visitantes sin cuenta
// (identificados por un guest_id anónimo de este navegador). Se guarda por
// la función save_cart_snapshot() — cart_snapshots no acepta escrituras
// directas de clientes (ver 20260928010000_cart_snapshots_guests_and_write_access.sql).
let cartSyncTimer: ReturnType<typeof setTimeout> | null = null;
const CART_SYNC_DEBOUNCE_MS = 1500;

function syncCartSnapshotToServer() {
  if (cartSyncTimer) clearTimeout(cartSyncTimer);

  const userId = currentUserId;
  // El carrito de prueba de un admin no debe aparecer como "carrito abandonado" de un cliente.
  if (currentUserIsAdmin) return;
  // Visitante: solo se crea su id anónimo cuando de verdad tiene algo en el
  // carrito (no por cada visita). Logueado: se manda el id existente para
  // que la base borre su fila de visitante, que ya pasó a la cuenta.
  const guestId = userId
    ? getExistingGuestCartId()
    : (cartItems.length > 0 ? getOrCreateGuestCartId() : getExistingGuestCartId());
  if (!userId && !guestId) return;

  cartSyncTimer = setTimeout(() => {
    const snapshotItems = cartItems.map(i => ({
      id: i.product.id,
      name: i.product.name,
      price: i.product.price,
      quantity: i.quantity,
      category: i.product.category,
      product_type: i.product.product_type,
      // Para que el admin distinga una renovación de una compra nueva y
      // sepa qué suscripción se estaba renovando.
      ...(i.product.renewal
        ? {
            renewal: true,
            subscription_id: i.product.subscription_id ?? null,
            renewal_note: i.product.renewal_note ?? null,
            renewal_days: i.product.renewal_days ?? null,
            renewal_service_id: i.product.renewal_service_id ?? null,
            expires_at: i.product.expires_at ?? null,
          }
        : i.product.purchase_days
          ? { purchase_days: i.product.purchase_days, purchase_service_id: i.product.purchase_service_id ?? null }
          : {}),
    }));

    void supabase
      .rpc('save_cart_snapshot' as never, {
        p_items: snapshotItems,
        p_subtotal: getCartSubtotal(),
        p_guest_id: guestId,
      } as never)
      .then(({ error }) => {
        if (error) console.warn('[cartStore] Error sincronizando carrito con el servidor:', error);
      });
  }, CART_SYNC_DEBOUNCE_MS);
}

export function initCartForUser(userId: string | null, isAdmin = false, isReseller = false) {
  // Un código/crédito aplicado es específico de la sesión de este usuario —
  // si cambia el usuario logueado en la misma pestaña, no debe arrastrarse.
  if (userId !== currentUserId) {
    promoOverride = null;
    ownerCreditPercentage = 0;
    ownerCreditDecision = 'pending';
  }

  currentUserId = userId;
  currentUserIsAdmin = isAdmin;
  currentUserIsReseller = isReseller;

  // Se carga apenas se conoce al usuario (no solo cuando abre el checkout):
  // es un dato de su perfil, el carrito debe poder mostrarlo/ofrecerlo desde
  // que lo ve, sin depender de a qué pantalla haya llegado. Se carga para
  // CUALQUIER usuario, incluidos resellers — un reseller puede ser dueño de
  // un código y quiere ver su saldo en /dashboard igual que cualquiera; lo
  // que sí queda excluido para resellers es aplicarlo a una compra propia
  // (resolveActiveDiscount más abajo, y isCartUserReseller() para las
  // pantallas que ofrecen aplicar/diferir).
  if (userId) {
    void syncOwnerCredit(userId);
  }

  // Limpiar suscripción anterior si existe
  if (unsubscribeStorage) {
    unsubscribeStorage();
  }
  
  // Cargar carrito del nuevo usuario (ya viene sin items expirados)
  cartItems = loadCartItemsFromStorage(userId);

  // Si armó el carrito como visitante y después inició sesión (o se
  // registró), esos productos pasan a su cuenta en vez de perderse. Al
  // sincronizar, la base borra el carrito de visitante (save_cart_snapshot).
  if (userId) {
    const guestItems = loadCartItemsFromStorage(null);
    if (guestItems.length > 0) {
      const sameLine = (a: CartItem, b: CartItem) =>
        a.product.renewal && b.product.renewal
          ? a.product.subscription_id === b.product.subscription_id
          : !a.product.renewal && !b.product.renewal &&
            a.product.id === b.product.id &&
            a.product.duration_days === b.product.duration_days &&
            (a.product.cart_key ?? null) === (b.product.cart_key ?? null);
      const toAdd = (guestItems as CartItem[]).filter((guest) => !cartItems.some((mine) => sameLine(mine, guest)));
      cartItems = [...cartItems, ...toAdd];
      clearGuestCartStorage();
      persistCart();
    }
  }
  
  // Suscribirse a cambios de storage para el nuevo usuario
  unsubscribeStorage = subscribeCartStorage((items: CartItem[]) => {
    cartItems = items;
    notify();
  }, userId);
  
  notify();
}

export function getCartItems() { return cartItems; }

/** `syncServer: false` guarda el carrito solo en este navegador, sin tocar
 * el snapshot del admin ("Carritos sin completar"). Lo usa la purga de los
 * 30 minutos: antes el snapshot se sincronizaba con el carrito ya purgado y
 * el carrito desaparecía del admin justo cuando se volvía "abandonado".
 * Cualquier acción real del cliente (agregar, quitar, vaciar, comprar)
 * vuelve a sincronizar el carrito tal cual está. */
function persistCart(options: { syncServer?: boolean } = {}) {
  saveCartItemsToStorage(cartItems, currentUserId);
  if (options.syncServer !== false) syncCartSnapshotToServer();
}

/** Quita del carrito los productos que llevan más de 30 minutos agregados.
 * Devuelve true si cambió algo (ya persistió y notificó). */
export function purgeExpiredCartItems(): boolean {
  const before = cartItems.length;
  if (before === 0) return false;
  const kept = cartItems.filter(item => !isCartItemExpired(item));
  if (kept.length === before) return false;
  cartItems = kept;
  // Sin sincronizar: el admin tiene que seguir viendo lo que el cliente dejó.
  persistCart({ syncServer: false });
  notify();
  return true;
}

// Purga periódica mientras la pestaña está abierta: sin esto, un producto
// que venció solo desaparecería al recargar la página.
if (typeof window !== 'undefined') {
  window.setInterval(() => {
    purgeExpiredCartItems();
  }, 60 * 1000);
}

export function addToCart(product: CartProduct) {
  if (!product?.id) return;

  // Modo mantenimiento: solo se aceptan renovaciones (el admin puede seguir
  // probando compras). La base también lo bloquea, esto evita el viaje.
  if (!product.renewal && blockedByMaintenance()) return;

  // Antes de agregar, limpiar lo que ya venció (30 min por producto).
  purgeExpiredCartItems();

  if (!currentUserIsAdmin) {
    trackEvent('add_to_cart', typeof window !== 'undefined' ? window.location.pathname : '/', currentUserId, {
      product_id: product.id,
      product_name: product.name,
      price: product.price,
    });
  }

  // Renovaciones SÍ deduplican por subscription_id (no tiene sentido duplicarlas).
  // Las compras nuevas pueden tener la misma identificación de producto pero
  // una duración distinta, por lo que solo se agrupan si duración y clave coinciden.
  if (product.renewal && product.subscription_id) {
    const existingIndex = cartItems.findIndex(
      i => i.product.subscription_id === product.subscription_id
    );

    if (existingIndex !== -1) {
      // Ya estaba en el carrito: refrescar con los datos actuales del producto (precio, fecha de expiración, nota de renovación) en vez de dejar los datos viejos con los que se agregó la primera vez.
      cartItems = cartItems.map((item, index) =>
        index === existingIndex ? { product, quantity: 1, addedAt: Date.now() } : item
      );
      persistCart();
      notify();
      return;
    }

    cartItems = [...cartItems, { product, quantity: 1, addedAt: Date.now() }];
    persistCart();
    notify();
    return;
  }

  const existing = cartItems.find(i =>
    i.product.id === product.id &&
    i.product.duration_days === product.duration_days &&
    (product.cart_key ? i.product.cart_key === product.cart_key : true) &&
    !i.product.renewal
  );

  if (existing) {
    cartItems = cartItems.map(i =>
      i.product.id === product.id &&
      i.product.duration_days === product.duration_days &&
      (product.cart_key ? i.product.cart_key === product.cart_key : true) &&
      !i.product.renewal
        // Re-agregar el mismo producto reinicia sus 30 minutos.
        ? { ...i, quantity: i.quantity + 1, addedAt: Date.now() }
        : i
    );
  } else {
    cartItems = [...cartItems, { product, quantity: 1, addedAt: Date.now() }];
  }

  persistCart();
  notify();
}

/**
 * Un ítem con promoción de complemento solo mantiene su descuento mientras el
 * producto que la activa siga en el carrito. Si el cliente lo saca, el ítem
 * vuelve a su precio de catálogo; de lo contrario el checkout enviaría un
 * total que validate_order_total rechaza con un error genérico.
 * Devuelve true si algo cambió.
 */
function reconcileBundleItems(): boolean {
  let changed = false;
  cartItems = cartItems.map(item => {
    const triggerId = item.product.bundle_trigger_service_id;
    if (!item.product.bundle_promo_id || !triggerId) return item;
    const triggerPresent = cartItems.some(
      other => other.product.id === triggerId && !other.product.bundle_promo_id
    );
    if (triggerPresent) return item;
    changed = true;
    const basePrice = item.product.base_price ?? item.product.price;
    const { bundle_promo_id, bundle_promo_percentage, bundle_trigger_service_id, ...rest } = item.product;
    return { ...item, product: { ...rest, price: basePrice } };
  });
  return changed;
}

export function removeFromCart(key: string) {
  const removed = cartItems.filter(i => i.product.cart_key === key || i.product.id === key);
  cartItems = cartItems.filter(i => i.product.cart_key !== key && i.product.id !== key);
  reconcileBundleItems();
  if (!currentUserIsAdmin) {
    trackEvent('remove_from_cart', typeof window !== 'undefined' ? window.location.pathname : '/', currentUserId, {
      key,
    });
  }
  // Best-effort: si este ítem tenía stock reclamado (ver
  // hooks/shop/useStockClaim.ts), liberarlo apenas sale del carrito en vez
  // de esperar a que expire sola a los 30 min.
  removed.forEach(i => { void releaseStockReservation(i.product.name); });
  persistCart();
  notify();
}


/**
 * Cambia el tiempo de renovación de una suscripción que ya está en el
 * carrito (PlanDurationSelector). `option` sale de fetchRenewalPlanOptions;
 * `price` es el precio final ya calculado para este usuario. Elegir el plan
 * de la suscripción limpia la elección y queda la renovación normal.
 */
export function setRenewalPlan(
  subscriptionId: string,
  option: { serviceId: string; name: string; price: number; durationDays: number; serviceDays: number; isDefault: boolean; proportional: boolean },
) {
  let changed = false;
  cartItems = cartItems.map((item) => {
    if (!item.product.renewal || item.product.subscription_id !== subscriptionId) return item;
    const defaultServiceId = item.product.renewal_default_service_id ?? item.product.id;
    changed = true;
    return {
      ...item,
      product: {
        ...item.product,
        id: option.serviceId,
        name: option.name,
        price: option.price,
        duration_days: option.durationDays,
        renewal_default_service_id: defaultServiceId,
        renewal_days: option.isDefault ? undefined : option.durationDays,
        renewal_service_id: option.isDefault || option.proportional ? undefined : option.serviceId,
        renewal_service_days: option.serviceDays,
        // Clave estable aunque cambie product.id: si no, quitar del carrito
        // por id podía llevarse también una compra nueva del mismo servicio.
        cart_key: item.product.cart_key ?? `renewal-${subscriptionId}`,
      },
    };
  });
  if (!changed) return;
  persistCart();
  notify();
}

/**
 * Cambia el tiempo de una compra nueva que ya está en el carrito
 * (PlanDurationSelector). El servicio (`id`) no cambia: se compra el mismo
 * plan con más días. `option` sale de fetchRenewalPlanOptions y `price` es
 * el precio final ya calculado para este usuario. Si ya había otra línea
 * igual (mismo servicio y tiempo), se suman.
 */
export function setPurchasePlan(
  cartKey: string,
  option: { serviceId: string; price: number; durationDays: number; serviceDays: number; isDefault: boolean; proportional: boolean },
) {
  const index = cartItems.findIndex(i => !i.product.renewal && (i.product.cart_key ?? i.product.id) === cartKey);
  if (index === -1) return;
  const item = cartItems[index];
  const nextKey = `${item.product.id}-${option.durationDays}`;
  const product: CartProduct = {
    ...item.product,
    price: option.price,
    duration_days: option.durationDays,
    purchase_days: option.isDefault ? undefined : option.durationDays,
    purchase_service_id: option.isDefault || option.proportional ? undefined : option.serviceId,
    purchase_service_days: option.isDefault ? undefined : option.serviceDays,
    // Misma clave que arma ProductCard (`${id}-${días}`): si quedara la
    // vieja, agregar otra vez el plan desde la tienda crearía una segunda
    // línea con la misma clave.
    cart_key: nextKey,
  };
  const duplicateIndex = cartItems.findIndex((i, n) => n !== index && !i.product.renewal && i.product.cart_key === nextKey);
  cartItems = duplicateIndex === -1
    ? cartItems.map((i, n) => (n === index ? { ...i, product } : i))
    : cartItems
        .map((i, n) => (n === duplicateIndex ? { ...i, quantity: i.quantity + item.quantity } : i))
        .filter((_, n) => n !== index);
  persistCart();
  notify();
}

export function setCartItemQuantity(key: string, quantity: number) {
  if (quantity < 1) return;
  cartItems = cartItems.map(i =>
    (i.product.cart_key === key || i.product.id === key)
      // El producto en oferta de una promoción de complemento se lleva con
      // descuento UNA sola vez por compra.
      ? { ...i, quantity: i.product.bundle_promo_id ? 1 : quantity }
      : i
  );
  persistCart();
  notify();
}

export function clearCart() {
  const cleared = cartItems;
  cartItems = [];
  promoOverride = null;
  // Si el crédito se aplicó y esto es el clear() que corre CheckoutDialog al
  // confirmar una compra exitosa, el servidor ya lo consumió (reset a 0 vía
  // consume_pending_discount) — se refresca de una para que el próximo
  // carrito arranque con el saldo real, no con el que había antes de pagar
  // (nada más vuelve a llamar a initCartForUser solo porque el carrito se
  // vació, así que hay que disparar el refetch acá mismo).
  if (currentUserId && ownerCreditDecision === 'applied') {
    const userId = currentUserId;
    ownerCreditPercentage = 0;
    ownerCreditDecision = 'pending';
    void syncOwnerCredit(userId);
  }
  // Cubre tanto un vaciado manual como el clear() que corre CheckoutDialog/
  // index.tsx al confirmar una compra exitosa — la reserva temporal ya no hace falta,
  // la venta real es la que ahora cuenta en el stock.
  cleared.forEach(i => { void releaseStockReservation(i.product.name); });
  persistCart();
  notify();
}

// El carrito persiste hasta 24h en localStorage con el precio que tenía el
// producto al agregarlo. Si el admin cambia el precio del catálogo mientras
// tanto, el checkout termina enviando un total viejo que ya no coincide con
// el catálogo. Se re-sincroniza contra el precio vigente antes de pagar —
// incluidas las renovaciones (antes quedaban afuera: si el precio subía
// mientras la renovación esperaba hasta 24h en el carrito, el checkout
// mandaba el total viejo y el trigger de validación lo rechazaba; si
// bajaba, el cliente pagaba de más sin que nadie lo notara).
//
// `getResellerPrice`, si se pasa, resuelve el precio real de un reseller
// (defaults + su propia fila) para los servicios de streaming — sin esto,
// un reseller terminaría pagando el precio normal de cliente al refrescar,
// aunque lo haya agregado al carrito a su precio correcto.
// `getResellerGamingPrice` hace lo mismo para las RECARGAS gaming
// (gaming_reseller_price_defaults + gaming_reseller_prices). Sin esto, al
// abrir el checkout un reseller veía su recarga repreciada al precio de
// cliente normal y el pedido se rechazaba con "El precio de este producto
// cambió", porque el servidor sí recalcula la tarifa de reseller
// (resolveLegitimateGamingUnitPrice) y los dos números no coincidían.
export async function refreshCartPrices(
  getResellerPrice?: (serviceId: string, currentPrice: number, promoRegularPrice?: number | null) => number,
  getResellerGamingPrice?: (gamingProductId: string, regularPrice: number) => number,
): Promise<boolean> {
  const refreshable = cartItems.filter(i => i.product.id);
  if (refreshable.length === 0) return false;

  const streamingIds = Array.from(new Set(
    refreshable
      .filter(i => i.product.product_type !== 'gaming_topup')
      // Compra con más tiempo: el precio sale de la variante con ese tiempo.
      .map(i => (!i.product.renewal && i.product.purchase_service_id) || i.product.id)
  ));
  const gamingIds = Array.from(new Set(
    refreshable
      .filter(i => i.product.product_type === 'gaming_topup' && i.product.gaming_product_id)
      .map(i => i.product.gaming_product_id as string)
  ));

  const priceById: Record<string, number> = {};

  try {
    if (streamingIds.length > 0) {
      // Antes de leer el precio vigente, activa/vence las promociones de
      // precio que ya correspondan (ya no hay pg_cron): si una venció hace
      // segundos, el carrito se reprecia al regular acá y no en el trigger.
      await syncServicePromotions({ force: true });
      let { data, error } = await supabase
        .from('services')
        .select('id, price, promo_regular_price' as 'id, price')
        .in('id', streamingIds);
      // `promo_regular_price` puede no existir si la migración todavía no se corrió.
      if (error && isSchemaCacheMissingColumnError(error)) {
        ({ data, error } = await supabase.from('services').select('id, price').in('id', streamingIds));
      }
      ((data || []) as Array<{ id: string; price: number; promo_regular_price?: number | null }>).forEach((s) => {
        const currentPrice = Number(s.price);
        const promoRegular = s.promo_regular_price === null || s.promo_regular_price === undefined ? null : Number(s.promo_regular_price);
        // Con promo activa, el reseller paga el menor entre el precio promo y
        // su precio normal (resolveResellerUnitPrice); por eso se pasa el
        // precio regular explícito, recién leído, y no el del snapshot.
        priceById[s.id] = getResellerPrice ? getResellerPrice(s.id, currentPrice, promoRegular) : currentPrice;
      });
    }
    if (gamingIds.length > 0) {
      const { data } = await supabase.from('gaming_products').select('id, price').in('id', gamingIds);
      (data || []).forEach((g: { id: string; price: number }) => {
        const regularPrice = Number(g.price);
        priceById[g.id] = getResellerGamingPrice ? getResellerGamingPrice(g.id, regularPrice) : regularPrice;
      });
    }
  } catch (error) {
    console.warn('[cartStore] Error revalidando precios del carrito:', error);
    return false;
  }

  // Antes de repreciar: si el producto que activaba una promo ya no está en
  // el carrito, el ítem en oferta vuelve a su precio normal.
  let changed = reconcileBundleItems();
  cartItems = cartItems.map(item => {
    const catalogId = item.product.product_type === 'gaming_topup'
      ? item.product.gaming_product_id
      : (!item.product.renewal && item.product.purchase_service_id) || item.product.id;
    const catalogPrice = catalogId ? priceById[catalogId] : undefined;
    if (catalogPrice === undefined) return item;
    // Un ítem con promoción de complemento debe volver a rebajarse sobre el
    // precio de catálogo vigente; si no, el refresco le borraría el descuento.
    const pct = item.product.bundle_promo_id ? (item.product.bundle_promo_percentage ?? 0) : 0;
    // Renovación o compra con un tiempo que no está en el catálogo:
    // proporcional al precio vigente del plan (misma cuenta que
    // PlanDurationSelector).
    const renewalPrice = item.product.renewal && item.product.renewal_days && item.product.renewal_service_days
      ? proportionalRenewalPrice(catalogPrice, item.product.renewal_service_days, item.product.renewal_days)
      : !item.product.renewal && item.product.purchase_days && item.product.purchase_service_days
        ? proportionalRenewalPrice(catalogPrice, item.product.purchase_service_days, item.product.purchase_days)
        : catalogPrice;
    const freshPrice = pct > 0
      ? Math.round(catalogPrice * (1 - pct / 100) * 100) / 100
      : renewalPrice;
    if (Math.abs(freshPrice - item.product.price) > 0.001 || (pct > 0 && item.product.base_price !== catalogPrice)) {
      changed = true;
      return {
        ...item,
        product: {
          ...item.product,
          price: freshPrice,
          ...(pct > 0 ? { base_price: catalogPrice } : {}),
        },
      };
    }
    return item;
  });

  if (changed) {
    persistCart();
    notify();
  }
  return changed;
}

export function getCartSubtotal() {
  return cartItems.reduce((sum, i) => sum + i.product.price * i.quantity, 0);
}

/** Separa el subtotal del carrito entre recargas gaming (topup o gift card,
 * `product_type === 'gaming_topup'`), renovaciones (`product.renewal`) y
 * todo lo demás (streaming nuevo, combos). `renewal` queda separado de
 * `streaming` para que el código promocional / crédito acumulado (que solo
 * son para compras nuevas, ver getCartDiscount()) nunca lo toquen, aunque el
 * descuento automático por cantidad sí lo sigue incluyendo (comportamiento
 * sin cambios). */
function getCartSubtotalsByCategory() {
  return cartItems.reduce(
    (acc, i) => {
      const amount = i.product.price * i.quantity;
      // Los ítems con promoción de complemento se calculan aparte
      // (getBundleExtraDiscount): ya vienen rebajados y su descuento NO se
      // suma al del código/crédito ni al automático por cantidad — se aplica
      // el mayor de los dos.
      if (i.product.bundle_promo_id) return acc;
      if (i.product.product_type === 'gaming_topup') acc.gaming += amount;
      else if (i.product.renewal) acc.renewal += amount;
      else acc.streaming += amount;
      return acc;
    },
    { gaming: 0, streaming: 0, renewal: 0 },
  );
}

/** Ahorro ya incluido en el precio de los ítems con promoción de complemento
 * (precio de catálogo − precio rebajado). No se resta del subtotal: los
 * ítems ya vienen con el precio promocional. */
export function getCartBundleSavings() {
  return cartItems.reduce((sum, i) => {
    if (!i.product.bundle_promo_id) return sum;
    const base = i.product.base_price ?? i.product.price;
    return sum + Math.max(base - i.product.price, 0) * i.quantity;
  }, 0);
}

/** ¿Hay algún ítem con promoción de complemento en el carrito? Mientras lo
 * haya, los códigos promocionales y el crédito acumulado no se pueden usar:
 * las promociones no son combinables con cupones. */
export function getCartHasBundlePromo() {
  return cartItems.some(i => Boolean(i.product.bundle_promo_id));
}

/** Monto del descuento automático por cantidad (10% desde `minItems`, por
 * defecto), sin considerar código/crédito — extraído para poder compararlo
 * contra el descuento de código/crédito en resolveActiveDiscount() y en la
 * vista previa del modal de crédito acumulado (previewOwnerCreditEffectivePercentage). */
function resolveQuantityDiscount(): number {
  if (!discountSettings.active) return 0;

  // El descuento por cantidad siempre aplica a clientes normales; a un
  // reseller solo si el admin lo habilitó explícitamente (ya compra a su
  // propio precio configurado, así que por defecto no debería sumarse).
  if (currentUserIsReseller && !discountSettings.appliesToResellers) return 0;
  const totalItems = getCartCount();
  if (totalItems < discountSettings.minItems) return 0;

  // El descuento automático por cantidad NUNCA toca recargas gaming (topup
  // o gift card), pero sí sigue incluyendo renovaciones (a diferencia del
  // código/crédito de abajo, que las excluye).
  const { streaming, renewal } = getCartSubtotalsByCategory();
  return (streaming + renewal) * (discountSettings.percentage / 100);
}

/** Qué descuento está activo y cuánto suma — una sola función para que el
 * monto (getCartDiscount) y la etiqueta que lo explica
 * (computeDiscountBreakdown) nunca puedan quedar desincronizados entre sí
 * (antes cada una miraba `promoOverride` por su cuenta y podían mostrar un
 * monto de un tipo con la etiqueta de otro). */
function resolveActiveDiscount(): { mode: 'override' | 'quantity' | 'none'; amount: number } {
  const quantityAmount = resolveQuantityDiscount();

  // Un código promocional o el crédito acumulado del dueño reemplazan el
  // descuento por cantidad de abajo — nunca se suman los dos. Ambos son
  // exclusivos de clientes normales (los resellers ya compran a su propio
  // precio configurado, ver Parte 4 del plan de códigos promocionales) y no
  // se apagan con `discount_active` (son una acción explícita del cliente,
  // no el descuento automático que ese interruptor controla). Tampoco se
  // combinan con una promoción de complemento activa (getCartHasBundlePromo).
  if (promoOverride && !currentUserIsReseller && !getCartHasBundlePromo()) {
    // Un código promocional o el crédito acumulado del dueño son solo para
    // compras nuevas: una renovación ya es un cliente existente pagando por
    // continuar el mismo servicio, no la adquisición que el código busca
    // incentivar — por eso `streaming` acá excluye las renovaciones
    // (ver getCartSubtotalsByCategory()) y no reciben ningún descuento.
    //
    // La franja 20%/30% también se decide solo por cantidad de productos
    // streaming NUEVOS — un gaming/gift card o una renovación sumados al
    // lado no deben subir a nadie de franja.
    const pct = promoOverride.type === 'code' ? (getCartStreamingCount() <= 1 ? 20 : 30) : promoOverride.percentage;
    const { gaming, streaming } = getCartSubtotalsByCategory();
    // Ninguna recarga gaming (topup o gift card) recibe el % completo del
    // código/crédito: ya tiene margen más ajustado que streaming, así que se
    // topa igual que hace `resolveLegitimateGamingUnitPrice` al recalcular
    // el precio real del pedido.
    const gamingPct = Math.min(pct, GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE);
    const overrideAmount = streaming * (pct / 100) + gaming * (gamingPct / 100);

    // Un código/crédito nunca puede dejar al cliente con MENOS descuento que
    // el automático por cantidad que ya tenía antes de decidir — en un
    // carrito de puras renovaciones (excluidas del override de arriba, pero
    // no del automático) el override daba 0 y "pisaba" el 10% ya aplicado.
    // Si el automático da más, se mantiene ese en su lugar. Esto también
    // determina si el crédito realmente se "gasta": ver el filtro por
    // `key === 'owner-credit'` en computeDiscountBreakdown() y su uso en
    // CheckoutDialog para decidir si se consume el saldo del dueño.
    if (overrideAmount >= quantityAmount) {
      return { mode: 'override', amount: overrideAmount };
    }
  }

  return quantityAmount > 0 ? { mode: 'quantity', amount: quantityAmount } : { mode: 'none', amount: 0 };
}

/** Cuánto daría el crédito acumulado del dueño si se aplicara a ESTE
 * carrito ahora mismo, sin tocar ningún estado — comparado contra lo que ya
 * da el descuento por cantidad, para el modal de oferta (antes de que el
 * cliente decida) y para saber si "Aplicarlo ahora" realmente suma algo. */
function previewOwnerCreditAmounts() {
  const quantityAmount = resolveQuantityDiscount();
  let overrideAmount = 0;

  if (ownerCreditPercentage > 0 && !currentUserIsReseller && !getCartHasBundlePromo()) {
    const { gaming, streaming } = getCartSubtotalsByCategory();
    const gamingPct = Math.min(ownerCreditPercentage, GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE);
    overrideAmount = streaming * (ownerCreditPercentage / 100) + gaming * (gamingPct / 100);
  }

  return { quantityAmount, overrideAmount };
}

/** Vista previa de qué % de descuento efectivo vería el cliente si aplica su
 * crédito acumulado a ESTE carrito, antes de que decida (para el mensaje del
 * modal de OwnerCreditOfferModal) — usa la misma comparación contra el
 * descuento por cantidad que resolveActiveDiscount() aplicaría después de
 * apretar "Aplicarlo ahora", para no prometer un % que el carrito actual no
 * sostiene (ver bug de carritos de solo renovaciones). */
export function previewOwnerCreditEffectivePercentage() {
  const subtotal = getCartSubtotal();
  if (subtotal <= 0 || ownerCreditPercentage <= 0) return 0;
  const { quantityAmount, overrideAmount } = previewOwnerCreditAmounts();
  return Math.round((Math.max(quantityAmount, overrideAmount) / subtotal) * 1000) / 10;
}

/** true solo si aplicar el crédito ahora mejoraría el descuento que el
 * carrito ya tiene por cantidad — si da igual o menos (ej. carrito de solo
 * renovaciones, o de recargas gaming por encima de su tope), "Aplicarlo
 * ahora" no cambiaría nada y el modal no debe insinuar que sí. */
export function previewOwnerCreditHasBenefit() {
  if (ownerCreditPercentage <= 0) return false;
  const { quantityAmount, overrideAmount } = previewOwnerCreditAmounts();
  return overrideAmount > quantityAmount;
}

export function getCartDiscount() {
  return resolveActiveDiscount().amount;
}

/** Una línea del resumen de descuentos, con el motivo exacto por el que se
 * aplicó. `alreadyInPrice` = el ahorro ya está reflejado en el precio de los
 * ítems (promociones de complemento), así que no se vuelve a restar. */
export interface CartDiscountLine {
  key: string;
  label: string;
  amount: number;
  alreadyInPrice: boolean;
}

function computeDiscountBreakdown(): CartDiscountLine[] {
  const lines: CartDiscountLine[] = [];

  cartItems.forEach((i) => {
    if (!i.product.bundle_promo_id) return;
    const base = i.product.base_price ?? i.product.price;
    const saving = Math.max(base - i.product.price, 0) * i.quantity;
    if (saving <= 0) return;
    const pct = Math.round(i.product.bundle_promo_percentage ?? 0);
    lines.push({
      key: `bundle-${i.product.cart_key || i.product.id}`,
      label: `Promoción: ${i.product.name} con ${pct}% de descuento`,
      amount: saving,
      alreadyInPrice: true,
    });
  });

  const { mode, amount: main } = resolveActiveDiscount();
  if (main > 0) {
    if (mode === 'override' && promoOverride?.type === 'code') {
      const pct = getCartStreamingCount() <= 1 ? 20 : 30;
      lines.push({ key: 'promo-code', label: `Código promocional (${pct}% por tu compra)`, amount: main, alreadyInPrice: false });
    } else if (mode === 'override' && promoOverride?.type === 'owner_credit') {
      lines.push({
        key: 'owner-credit',
        label: `Crédito acumulado de tu código (${Math.round(promoOverride.percentage)}%)`,
        amount: main,
        alreadyInPrice: false,
      });
    } else {
      lines.push({
        key: 'quantity',
        label: `Descuento por llevar ${discountSettings.minItems}+ servicios (${discountSettings.percentage}%)`,
        amount: main,
        alreadyInPrice: false,
      });
    }
  }

  return lines;
}

let discountBreakdownCache: { version: number; lines: CartDiscountLine[] } | null = null;

/** Detalle de por qué se descontó cada monto, para mostrarlo en el carrito,
 * en el checkout y en el mensaje de WhatsApp. */
export function getCartDiscountBreakdown(): CartDiscountLine[] {
  if (discountBreakdownCache && discountBreakdownCache.version === cartVersion) {
    return discountBreakdownCache.lines;
  }
  const lines = computeDiscountBreakdown();
  discountBreakdownCache = { version: cartVersion, lines };
  return lines;
}

/**
 * % de descuento real que terminó aplicándose sobre el subtotal (redondeado a
 * 1 decimal), no el % nominal del código/crédito. En un carrito con gaming o
 * gift cards ambos difieren — el código puede ser "30%" pero esa parte del
 * carrito está topada a `GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE` — así que la
 * UI debe mostrar siempre este valor, nunca el % crudo del código, para no
 * prometerle al cliente un descuento mayor al que el total refleja.
 */
export function getEffectiveDiscountPercentage() {
  const subtotal = getCartSubtotal();
  if (subtotal <= 0) return 0;
  return Math.round((getCartDiscount() / subtotal) * 1000) / 10;
}

/**
 * Comisión de servicio sobre las RECARGAS gaming del carrito. Quedan fuera:
 * streaming, las gift cards (`gaming_category === 'gift_card'`, se venden al
 * precio del catálogo tal cual) y Zinli. Se calcula sobre el importe ya
 * descontado, para que un código promocional no termine cobrando comisión
 * sobre plata que el cliente no paga. Un reseller nunca la paga.
 */
export function getCartGamingCommission() {
  if (currentUserIsReseller) return 0;
  const base = cartItems.reduce((sum, i) => {
    if (i.product.product_type !== 'gaming_topup') return sum;
    if (i.product.gaming_category === 'gift_card') return sum;
    if (isCommissionExemptGamingProduct(i.product.name)) return sum;
    return sum + i.product.price * i.quantity;
  }, 0);
  if (base <= 0) return 0;

  const { gaming } = getCartSubtotalsByCategory();
  const discount = getCartDiscount();
  const subtotal = getCartSubtotal();
  // Porción del descuento que cae sobre gaming (el resto es streaming).
  const gamingDiscount = subtotal > 0 && gaming > 0
    ? Math.min(discount * (gaming / subtotal), base)
    : 0;
  const netBase = Math.max(base - gamingDiscount, 0);
  return Math.round(netBase * (GAMING_COMMISSION_PERCENTAGE / 100) * 100) / 100;
}

export function getCartTotal() {
  return getCartSubtotal() - getCartDiscount() + getCartGamingCommission();
}

export function getCartDiscountSettings(): CartDiscountSettings {
  return discountSettings;
}

export function getCartCount() {
  return cartItems.reduce((sum, i) => sum + i.quantity, 0);
}

/** Cantidad de productos streaming NUEVOS (ni 'gaming_topup' ni renovación)
 * en el carrito. Un gaming/gift card o una renovación sumados al lado no
 * deben subir a un cliente de la franja "1 producto" (20%) a la de "2+"
 * (30%) — el 20%/30% del código promocional se decide mirando solo esta
 * cantidad. Para saber si hay algo elegible para un código promocional en
 * general (incluye gaming/gift card, ver getCartDiscount()) usar
 * getCartPromoEligibleCount() en su lugar. */
export function getCartStreamingCount() {
  return cartItems.reduce(
    (sum, i) => (i.product.product_type === 'gaming_topup' || i.product.renewal ? sum : sum + i.quantity),
    0,
  );
}

/** Cantidad de productos en el carrito a los que SÍ se les puede aplicar un
 * código promocional / crédito acumulado: todo menos renovaciones (streaming
 * nuevo Y gaming/gift card, ver getCartDiscount() donde ambos reciben
 * descuento — gaming/gift card topado a GAMING_MAX_PROMO_DISCOUNT_PERCENTAGE).
 * Un carrito de solo renovaciones da 0 acá; un carrito de solo gift card (sin
 * ninguna renovación) NO debe dar 0 — antes se usaba getCartStreamingCount()
 * para este gate y eso bloqueaba mal ese caso, mostrando "no aplica a
 * renovaciones" en un carrito que no tenía ninguna. */
export function getCartPromoEligibleCount() {
  return cartItems.reduce((sum, i) => (i.product.renewal ? sum : sum + i.quantity), 0);
}

export function subscribeCart(listener: () => void) {
  listeners.push(listener);
  return () => { listeners = listeners.filter(l => l !== listener); };
}
