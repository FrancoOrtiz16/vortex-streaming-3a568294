/**
 * Sin dato de stock para ese nombre de servicio, se asume disponible en
 * vez de bloquear la compra por falta de datos — mismo criterio que ya
 * usa `ProductCard.tsx` (isNameOutOfStock) para el chequeo binario de la
 * primera unidad.
 */
export function wouldExceedStock(
  serviceName: string,
  quantityAlreadyInCart: number,
  stockMap: Map<string, number>,
): boolean {
  const key = serviceName.trim().toLowerCase();
  if (!stockMap.has(key)) return false;
  const available = stockMap.get(key) ?? 0;
  return quantityAlreadyInCart + 1 > available;
}
