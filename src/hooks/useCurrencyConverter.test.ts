import { describe, expect, it } from 'vitest';
import { shouldUseVES } from './useCurrencyConverter';

describe('Airtm checkout currency', () => {
  it('keeps Airtm payments in USD instead of converting them to bolivars', () => {
    expect(shouldUseVES({
      id: 'airtm',
      method_name: 'Airtm · prueba',
      method_type: 'Airtm',
      account_info: '',
      instructions: null,
    })).toBe(false);
  });
});