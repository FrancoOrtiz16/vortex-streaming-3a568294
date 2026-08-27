import { supabase } from '@/integrations/supabase/client';

/**
 * gamingPricing — precio real (verificado contra la base de datos) de una
 * recarga gaming para un usuario puntual.
 *
 * El precio que llega desde el checkout (carrito/estado de React) es un
 * número calculado en el navegador y nunca debe usarse para cobrar: se
 * recalcula acá, tanto al crear el pedido como al aprobarlo, así ambos
 * puntos usan exactamente la misma regla (catálogo, o precio de reseller si
 * corresponde) y no pueden divergir.
 */
export async function resolveLegitimateGamingUnitPrice(
  userId: string,
  gamingProductId: string | null
): Promise<{ price: number | null; error?: string }> {
  if (!gamingProductId) return { price: null, error: 'El pedido no tiene un producto de catálogo asociado' };

  const { data: product, error: productError } = await supabase
    .from('gaming_products')
    .select('price')
    .eq('id', gamingProductId)
    .maybeSingle();

  if (productError || !product) {
    return { price: null, error: 'No se pudo verificar el precio del producto en el catálogo' };
  }

  const regularPrice = Number(product.price) || 0;

  const { data: rolesData } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId);
  const isReseller = (rolesData || []).some((r: { role: string }) => r.role === 'reseller');
  if (!isReseller) return { price: regularPrice };

  const { data: priceRow } = await supabase
    .from('gaming_reseller_prices')
    .select('custom_price, discount_percent')
    .eq('reseller_id', userId)
    .eq('gaming_product_id', gamingProductId)
    .maybeSingle();

  if (!priceRow) return { price: regularPrice };
  if (priceRow.custom_price !== null && !Number.isNaN(priceRow.custom_price)) {
    return { price: Number(priceRow.custom_price) };
  }
  if (priceRow.discount_percent !== null && !Number.isNaN(priceRow.discount_percent)) {
    return { price: regularPrice * (1 - Number(priceRow.discount_percent) / 100) };
  }
  return { price: regularPrice };
}
