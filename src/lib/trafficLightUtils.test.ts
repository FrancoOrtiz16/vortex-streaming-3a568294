import { describe, expect, it } from 'vitest';
import { getDaysUntilExpiry, getTodayUTC, parseUTCDate } from './trafficLightUtils';

describe('UTC subscription date helpers', () => {
  it('parses dates using UTC day boundaries', () => {
    const parsed = parseUTCDate('2026-06-15T23:30:00-04:00');

    expect(parsed.getUTCFullYear()).toBe(2026);
    expect(parsed.getUTCMonth()).toBe(5);
    expect(parsed.getUTCDate()).toBe(16);
  });

  it('keeps day calculations consistent for dates that cross local timezones', () => {
    const today = getTodayUTC();
    const todayIso = new Date(Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate(),
      12,
    )).toISOString();

    expect(getDaysUntilExpiry(todayIso)).toBe(0);
  });
});
