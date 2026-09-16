/**
 * Comisión que PayPal retiene en los pagos internacionales de "bienes y
 * servicios" (la única forma de cobrar por PayPal sin pedirle al cliente
 * que envíe como "Friends & Family", lo que además le quita la protección
 * de comprador). Se suma al total del pedido SOLO cuando el cliente elige
 * pagar por PayPal, para que después de que PayPal se quede con su parte
 * a la tienda le siga llegando el precio completo del catálogo.
 *
 * Valor calculado a partir de la comisión real observada en la cuenta
 * usada: para recibir $15 el cliente tuvo que enviar $16,17
 * (1,17 / 15 = 7.8%).
 */
export const PAYPAL_FEE_PERCENTAGE = 7.8;

export function getPayPalFeeAmount(baseTotal: number) {
  if (!baseTotal || baseTotal <= 0) return 0;
  return Math.round(baseTotal * (PAYPAL_FEE_PERCENTAGE / 100) * 100) / 100;
}
