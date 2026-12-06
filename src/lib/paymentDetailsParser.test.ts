import { describe, expect, it } from 'vitest';
import { deserializePaymentDetails, getPaymentDetailLink, parsePaymentDetails, serializePaymentDetails } from './paymentDetailsParser';

describe('payment links', () => {
  it('keeps bank addresses, routing and account type distinct when editing', () => {
    const accountInfo = 'Banco: Lead Bank\nNúmero de Cuenta: 123456789012\nTipo de cuenta: CORRIENTE\nRouting: 101019644\nDirección del beneficiario: Av Lecuna Sur 11, Caracas, A 1011, VE\nDirección del banco: 1801 Main St., Kansas City, MO 64108';
    const restored = parsePaymentDetails(serializePaymentDetails(deserializePaymentDetails(accountInfo)));
    expect(restored.find((detail) => detail.label === 'Banco')?.value).toBe('Lead Bank');
    expect(restored.find((detail) => detail.label === 'Número de Cuenta')?.value).toBe('123456789012');
    expect(restored.find((detail) => detail.label === 'Tipo de cuenta')?.value).toBe('CORRIENTE');
    expect(restored.find((detail) => detail.label === 'Routing')?.value).toBe('101019644');
    expect(restored.find((detail) => detail.label === 'Dirección del banco')?.value).toBe('1801 Main St., Kansas City, MO 64108');
    expect(restored.find((detail) => detail.label === 'Dirección del beneficiario')?.value).toBe('Av Lecuna Sur 11, Caracas, A 1011, VE');
  });

  it('preserves the Airtm destination when loading and editing account details', () => {
    const accountInfo = 'Correo: jesusgonzalezortizfranco@gmail.com\nEnlace de pago: https://airtm.me/franco567k9pfw';
    const restored = serializePaymentDetails(deserializePaymentDetails(accountInfo));
    const link = parsePaymentDetails(restored).find((detail) => detail.label === 'Enlace de pago');
    expect(link?.value).toBe('https://airtm.me/franco567k9pfw');
    expect(getPaymentDetailLink(link?.value ?? '')).toBe('https://airtm.me/franco567k9pfw');
  });

  it('rejects unsafe schemes and embedded credentials', () => {
    for (const value of ['javascript:alert(1)', 'data:text/html,pay', 'http://airtm.me/test', 'https://user:pass@airtm.me/test']) {
      expect(getPaymentDetailLink(value)).toBeNull();
    }
    expect(getPaymentDetailLink('https://airtm.me/franco567k9pfw')).not.toBeNull();
  });
});