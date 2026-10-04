import { describe, expect, it } from 'vitest';
import { proportionalRenewalPrice } from './renewalPlanOptions';

describe('proportionalRenewalPrice', () => {
  it('reparte el precio del plan por día', () => {
    expect(proportionalRenewalPrice(5, 30, 15)).toBe(2.5);
    expect(proportionalRenewalPrice(5, 30, 90)).toBe(15);
    expect(proportionalRenewalPrice(5, 30, 540)).toBe(90);
  });

  it('redondea a centavos', () => {
    expect(proportionalRenewalPrice(4.99, 30, 15)).toBe(2.5);
    expect(proportionalRenewalPrice(14, 90, 365)).toBe(56.78);
  });

  it('no cambia el precio cuando la duración es la del plan', () => {
    expect(proportionalRenewalPrice(5, 30, 30)).toBe(5);
  });
});
