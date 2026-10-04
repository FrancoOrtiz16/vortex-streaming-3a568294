import { describe, expect, it } from 'vitest';
import { AMOUNT_PLACEHOLDER, buildPaymentMethodMessage } from './paymentMethodMessage';

describe('buildPaymentMethodMessage', () => {
  it('arma el mensaje de Pago Móvil con los datos y el monto en Bs primero', () => {
    const message = buildPaymentMethodMessage({
      method_name: 'Pago Móvil',
      method_type: 'Pago Móvil',
      account_info: 'Teléfono: 04241234567\nCédula: 12345678\nBanco: Mercantil\nTitular: Juan Pérez',
    });

    expect(message).toContain('*DATOS PARA PAGO — PAGO MÓVIL*');
    expect(message).toContain('📱 *Teléfono:* 04241234567');
    expect(message).toContain('🪪 *Cédula:* 12345678');
    expect(message).toContain('🏦 *Banco:* Mercantil');
    expect(message).toContain('👤 *Titular:* Juan Pérez');
    expect(message.indexOf(`Monto en Bs:* ${AMOUNT_PLACEHOLDER}`)).toBeLessThan(message.indexOf(`Monto en $:* ${AMOUNT_PLACEHOLDER}`));
  });

  it('en métodos en dólares pone primero el monto en $', () => {
    const message = buildPaymentMethodMessage({
      method_name: 'Binance Pay',
      method_type: 'Binance',
      account_info: 'pagos@ejemplo.com',
    });

    expect(message).toContain('📧 *Email:* pagos@ejemplo.com');
    expect(message.indexOf('Monto en $')).toBeLessThan(message.indexOf('Monto en Bs'));
  });
});
