import { parsePaymentDetails } from '@/lib/paymentDetailsParser';
import { shouldUseVES } from '@/hooks/useCurrencyConverter';

const DETAIL_EMOJI: Record<string, string> = {
  'Teléfono': '📱',
  'Cédula': '🪪',
  'Banco': '🏦',
  'Correo': '📧',
  'Email': '📧',
  'Titular': '👤',
  'Número de Cuenta': '🔢',
};

/** Espacio para que el admin escriba el monto antes de mandar el mensaje. */
export const AMOUNT_PLACEHOLDER = '________';

interface PaymentMethodForMessage {
  method_name: string;
  method_type?: string | null;
  account_info?: string | null;
  instructions?: string | null;
}

/**
 * Mensaje de WhatsApp con los datos de un método de pago, listo para pegarle
 * a un cliente (botón "Copiar" de Admin → Ajustes de Pago). Los datos salen
 * de account_info con el mismo parser que el checkout, y deja dos espacios
 * para el monto: en $ y en Bs. Para Pago Móvil/Transferencia (que se cobran
 * en bolívares, ver shouldUseVES) va primero el monto en Bs.
 */
export function buildPaymentMethodMessage(method: PaymentMethodForMessage): string {
  const details = parsePaymentDetails(method.account_info || '');
  const detailLines = details.map((detail) => {
    const emoji = DETAIL_EMOJI[detail.label] ?? '▪️';
    return detail.label === 'Detalle'
      ? `${emoji} ${detail.value}`
      : `${emoji} *${detail.label}:* ${detail.value}`;
  });

  const usdLine = `💵 *Monto en $:* ${AMOUNT_PLACEHOLDER}`;
  const vesLine = `💰 *Monto en Bs:* ${AMOUNT_PLACEHOLDER}`;
  const amountLines = shouldUseVES(method.method_type || method.method_name)
    ? [vesLine, usdLine]
    : [usdLine, vesLine];

  const instructions = method.instructions?.trim();

  return [
    `💳 *DATOS PARA PAGO — ${method.method_name.toUpperCase()}* 💳`,
    '',
    ...detailLines,
    ...(instructions ? ['', `📝 ${instructions}`] : []),
    '',
    ...amountLines,
    '',
    '📸 Una vez realizado el pago, envíanos la captura del comprobante por este chat para procesar tu pedido.',
    '',
    '⚠️ Verifica bien los datos antes de enviar. No nos hacemos responsables por pagos enviados a datos distintos a los indicados.',
    '',
    '¡Gracias por tu compra! 💙 *Vortex Streaming*',
  ].join('\n');
}
