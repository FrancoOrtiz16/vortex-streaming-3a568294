import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { applyResellerPriceEntry, mergeResellerPriceRows } from '@/lib/resellerPricing';

/** Fila de precio de reseller normalizada: `product_id` es `service_id` en
 * streaming y `gaming_product_id` en gaming. */
export interface PriceOverride {
  product_id: string;
  custom_price: number | null;
  discount_percent: number | null;
}

/** Un cambio del precio general de reseller de un producto. Es lo que
 * recibe la Edge Function `send-reseller-price-push` para armar el aviso con
 * el detalle. */
export interface ResellerPriceChange {
  product_id: string;
  old_price: number;
  new_price: number;
  reseller_ids: string[];
}

interface ResellerSpecificPriceOverride extends PriceOverride {
  reseller_id: string;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

const toMergeRows = (rows: PriceOverride[]) =>
  rows.map((row) => ({ service_id: row.product_id, custom_price: row.custom_price, discount_percent: row.discount_percent }));

/**
 * Compara el precio general de reseller (los defaults que configura el
 * admin, aplicados al precio de catálogo) antes y después de guardar. A
 * propósito NO mira las filas propias de cada reseller: el aviso solo
 * informa el precio al que el admin le vende a todos los resellers, nunca un
 * precio especial que alguno tuviera. Por eso todos los resellers reciben el
 * mismo cambio. Solo devuelve los productos cuyo precio efectivo realmente
 * cambió: tocar el descuento para que dé el mismo monto no genera aviso.
 */
export function computeResellerPriceChanges({
  products,
  resellerIds,
  previousDefaults,
  nextDefaults,
}: {
  products: Array<{ id: string; price: number }>;
  resellerIds: string[];
  previousDefaults: PriceOverride[];
  nextDefaults: PriceOverride[];
}): ResellerPriceChange[] {
  if (resellerIds.length === 0) return [];
  const previousMerged = mergeResellerPriceRows(toMergeRows(previousDefaults), []);
  const nextMerged = mergeResellerPriceRows(toMergeRows(nextDefaults), []);

  return products.flatMap((product) => {
    const oldPrice = round2(applyResellerPriceEntry(previousMerged[product.id], product.price));
    const newPrice = round2(applyResellerPriceEntry(nextMerged[product.id], product.price));
    return oldPrice === newPrice
      ? []
      : [{ product_id: product.id, old_price: oldPrice, new_price: newPrice, reseller_ids: resellerIds }];
  });
}

/** Detecta cambios efectivos causados por editar el precio base. */
export function computeBasePriceChanges({
  productId,
  previousBasePrice,
  nextBasePrice,
  resellerIds,
  defaultPrice,
  resellerPrices,
}: {
  productId: string;
  previousBasePrice: number;
  nextBasePrice: number;
  resellerIds: string[];
  defaultPrice?: PriceOverride;
  resellerPrices: ResellerSpecificPriceOverride[];
}): ResellerPriceChange[] {
  const overrideByReseller = new Map(resellerPrices.map((row) => [row.reseller_id, row]));
  const grouped = new Map<string, ResellerPriceChange>();

  for (const resellerId of resellerIds) {
    const resellerOverride = overrideByReseller.get(resellerId);
    const effective = mergeResellerPriceRows(
      defaultPrice ? toMergeRows([defaultPrice]) : [],
      resellerOverride ? toMergeRows([resellerOverride]) : [],
    )[productId];
    const oldPrice = round2(applyResellerPriceEntry(effective, previousBasePrice));
    const newPrice = round2(applyResellerPriceEntry(effective, nextBasePrice));
    if (oldPrice === newPrice) continue;

    const key = `${oldPrice}:${newPrice}`;
    const existing = grouped.get(key);
    if (existing) existing.reseller_ids.push(resellerId);
    else grouped.set(key, { product_id: productId, old_price: oldPrice, new_price: newPrice, reseller_ids: [resellerId] });
  }

  return Array.from(grouped.values());
}

/**
 * Dispara el aviso push a los resellers afectados, con el detalle de qué
 * producto cambió y de cuánto a cuánto (el texto lo arma la Edge Function a
 * partir del nombre real del producto en la base). Compartido entre los
 * precios de streaming y de gaming del panel admin. No lanza: informa el
 * resultado al admin con un toast.
 */
export async function sendResellerPriceChangePush(kind: 'streaming' | 'gaming', changes: ResellerPriceChange[]) {
  if (changes.length === 0) return;
  const resellerIds = Array.from(new Set(changes.flatMap((change) => change.reseller_ids)));

  // `invoke` no lanza: devuelve { error }. Se revisa explícitamente para
  // poder avisar al admin si el push no salió.
  const { data, error } = await supabase.functions.invoke('send-reseller-price-push', {
    body: { kind, changes, resellerIds },
  });
  if (error) {
    console.error(`[sendResellerPriceChangePush:${kind}] Error enviando aviso de precios`, error);
    toast.error('Precios guardados, pero no se pudo enviar el aviso push a los resellers');
    return;
  }
  const sent = Number((data as { sent?: number } | null)?.sent ?? 0);
  if (sent > 0) {
    toast.success(`Aviso push enviado a ${sent} dispositivo${sent === 1 ? '' : 's'}`);
  } else {
    toast.info('Precios guardados. Ningún reseller tiene notificaciones activadas.');
  }
}

/**
 * Aviso a los resellers cuando cambia el precio de VENTA de un servicio de
 * streaming: lee sus precios de reseller (general y por reseller), calcula a
 * quién le cambia de verdad y manda el push. Lo usan Inventario al editar un
 * precio y la aprobación de un cambio de precio de un proveedor. No lanza.
 */
export async function notifyResellersOfServicePriceChange(serviceId: string, previousPrice: number, nextPrice: number) {
  if (Math.round(previousPrice * 100) === Math.round(nextPrice * 100)) return;
  const [rolesResult, defaultsResult, overridesResult] = await Promise.all([
    supabase.from('user_roles').select('user_id').eq('role', 'reseller' as never),
    supabase.from('reseller_price_defaults').select('service_id, custom_price, discount_percent').eq('service_id', serviceId).maybeSingle(),
    supabase.from('reseller_prices').select('reseller_id, service_id, custom_price, discount_percent').eq('service_id', serviceId),
  ]);
  if (rolesResult.error || defaultsResult.error || overridesResult.error) {
    console.error('[notifyResellersOfServicePriceChange] No se pudo calcular el aviso reseller', rolesResult.error || defaultsResult.error || overridesResult.error);
    toast.error('Precio guardado, pero no se pudo preparar el aviso a los resellers');
    return;
  }
  const changes = computeBasePriceChanges({
    productId: serviceId,
    previousBasePrice: previousPrice,
    nextBasePrice: nextPrice,
    resellerIds: (rolesResult.data ?? []).map((row) => row.user_id),
    defaultPrice: defaultsResult.data
      ? { product_id: defaultsResult.data.service_id, custom_price: defaultsResult.data.custom_price, discount_percent: defaultsResult.data.discount_percent }
      : undefined,
    resellerPrices: (overridesResult.data ?? []).flatMap((row) =>
      row.reseller_id
        ? [{ reseller_id: row.reseller_id, product_id: row.service_id ?? serviceId, custom_price: row.custom_price, discount_percent: row.discount_percent }]
        : [],
    ),
  });
  await sendResellerPriceChangePush('streaming', changes);
}
