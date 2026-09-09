import { afterEach, describe, expect, it, vi } from 'vitest';
import { acquireCheckoutLock, releaseCheckoutLock } from './cartPersistence';

describe('checkout cross-tab lock', () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.useRealTimers();
  });

  it('permite adquirir el lock si nadie lo tiene tomado', () => {
    expect(acquireCheckoutLock('user-1')).toBe(true);
  });

  it('rechaza una segunda adquisición mientras el lock sigue vigente (simula otra pestaña)', () => {
    expect(acquireCheckoutLock('user-1')).toBe(true);
    // Sin liberar todavía: otra "pestaña" (misma clave de localStorage) que
    // intente confirmar el mismo checkout casi al mismo tiempo debe fallar.
    expect(acquireCheckoutLock('user-1')).toBe(false);
  });

  it('permite adquirir de nuevo después de liberar (checkout terminó)', () => {
    expect(acquireCheckoutLock('user-1')).toBe(true);
    releaseCheckoutLock('user-1');
    expect(acquireCheckoutLock('user-1')).toBe(true);
  });

  it('no bloquea a un usuario distinto', () => {
    expect(acquireCheckoutLock('user-1')).toBe(true);
    expect(acquireCheckoutLock('user-2')).toBe(true);
  });

  it('un lock viejo (pestaña que crasheó) expira solo después del TTL', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    expect(acquireCheckoutLock('user-1')).toBe(true);

    vi.setSystemTime(new Date('2026-01-01T00:00:30Z')); // +30s, todavía dentro del TTL
    expect(acquireCheckoutLock('user-1')).toBe(false);

    vi.setSystemTime(new Date('2026-01-01T00:01:05Z')); // +65s, ya expiró
    expect(acquireCheckoutLock('user-1')).toBe(true);
  });
});
