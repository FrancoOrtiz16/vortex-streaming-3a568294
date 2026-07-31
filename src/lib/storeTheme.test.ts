import { describe, expect, it } from 'vitest';
import { getServiceSkin, formatUsdAndBs } from './storeTheme';

describe('storeTheme helpers', () => {
  it('prefers an explicit skin over name-based inference', () => {
    const style = getServiceSkin('Prime Video + Max', 'netflix');
    expect(style.accent).toBe('#e50914');
  });

  it('formats usd and bs values with the expected structure', () => {
    const result = formatUsdAndBs(4.2, 95);
    expect(result.usd).toBe('$4.20');
    expect(result.bs).toBe('399,00 Bs.');
  });
});
