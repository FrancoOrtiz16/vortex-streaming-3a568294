/**
 * Saca tildes/diacríticos y pasa a minúsculas — el paso común para comparar
 * texto de método de pago sin depender de mayúsculas o acentos. Antes esto
 * mismo (NFD + sacar diacríticos + minúsculas) estaba reimplementado igual
 * en useCurrencyConverter.ts y CheckoutDialog/constants.ts por separado.
 */
export function stripDiacriticsLower(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}
