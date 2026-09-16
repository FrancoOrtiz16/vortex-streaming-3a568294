/**
 * Comisión que PayPal retiene en los pagos internacionales de "bienes y
 * servicios" (la única forma de cobrar por PayPal sin pedirle al cliente
 * que envíe como "Friends & Family", lo que además le quita la protección
 * de comprador). Se suma al total del pedido SOLO cuando el cliente elige
 * pagar por PayPal, para que después de que PayPal se quede con su parte
 * a la tienda le siga llegando el precio completo del catálogo.
 *
 * PayPal no cobra un % plano: cobra un % + un cargo fijo por transacción,
 * así que el % efectivo sube en montos chicos (el fijo pesa más) y baja en
 * montos grandes. Un % fijo único da mal en cualquier monto que no sea muy
 * cercano al que se usó para calibrarlo.
 *
 * Valores confirmados por el dueño del negocio contra la tarifa real de la
 * cuenta de PayPal usada para cobrar.
 */
export const PAYPAL_FEE_PERCENTAGE = 6.5;
export const PAYPAL_FEE_FIXED_USD = 0.40;

/**
 * Monto que hay que sumarle a `baseTotal` (precio de catálogo) para que,
 * después de que PayPal descuente su % + cargo fijo del monto ENVIADO por
 * el cliente, a la tienda le llegue exactamente `baseTotal`.
 */
export function getPayPalFeeAmount(baseTotal: number) {
  if (!baseTotal || baseTotal <= 0) return 0;
  const chargeAmount = (baseTotal + PAYPAL_FEE_FIXED_USD) / (1 - PAYPAL_FEE_PERCENTAGE / 100);
  return Math.round((chargeAmount - baseTotal) * 100) / 100;
}
