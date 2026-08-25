import { beforeEach, describe, expect, it, vi } from 'vitest';
import { calculateNextRenewal } from '@/lib/durationManager';
import { approvePayment } from './orderService';

/**
 * Mock mínimo del query builder de supabase-js: cada llamada a
 * `.from(table)` consume la siguiente respuesta encolada para esa tabla.
 * Los métodos intermedios (select/eq/update/insert/...) son no-op y
 * devuelven el propio chain; el chain es "thenable" para soportar tanto
 * `await supabase.from(...).update(...).eq(...)` (sin .select/.maybeSingle)
 * como `.maybeSingle()`/`.single()` explícitos.
 */
function createSupabaseMock(queues: Record<string, Array<{ data?: any; error?: any; count?: number }>>) {
  const fromCalls: string[] = [];
  let onSubscriptionsUpdate: ((payload: Record<string, unknown>) => void) | null = null;

  function createChain(table: string, result: { data?: any; error?: any; count?: number }) {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      ilike: () => chain,
      order: () => chain,
      limit: () => chain,
      update: (payload: Record<string, unknown>) => {
        if (table === 'subscriptions') onSubscriptionsUpdate?.(payload);
        return chain;
      },
      insert: () => chain,
      maybeSingle: () => Promise.resolve(result),
      single: () => Promise.resolve(result),
      then: (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject),
    };
    return chain;
  }

  const from = vi.fn((table: string) => {
    fromCalls.push(table);
    const queue = queues[table];
    const next = queue && queue.length > 0 ? queue.shift()! : { data: null, error: null };
    return createChain(table, next);
  });

  return {
    from,
    fromCalls,
    captureSubscriptionsUpdate(cb: (payload: Record<string, unknown>) => void) {
      onSubscriptionsUpdate = cb;
    },
  };
}

let mockSupabase: ReturnType<typeof createSupabaseMock>;

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: (...args: any[]) => mockSupabase.from(...(args as [string])) },
}));

describe('approvePayment', () => {
  beforeEach(() => {
    mockSupabase = createSupabaseMock({});
  });

  it('is a no-op when the subscription is already active (idempotency guard)', async () => {
    mockSupabase = createSupabaseMock({
      subscriptions: [{ data: { id: 'sub-1', service_id: 'srv-1', status: 'active' }, error: null }],
    });

    const result = await approvePayment('sub-1');

    expect(result).toEqual({ ok: true });
    // Solo debió consultar la suscripción; nunca debió llegar a actualizarla
    // ni a registrar un pago duplicado en payment_history.
    expect(mockSupabase.fromCalls).toEqual(['subscriptions']);
  });

  it('fails with a clear error when the subscription has no linked service_id', async () => {
    mockSupabase = createSupabaseMock({
      subscriptions: [{ data: { id: 'sub-1', service_id: null, status: 'pending_approval' }, error: null }],
    });

    const result = await approvePayment('sub-1');

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/servicio vinculado/i);
  });

  it('fails when the catalog service has no recognized plan_type', async () => {
    mockSupabase = createSupabaseMock({
      subscriptions: [{ data: { id: 'sub-1', service_id: 'srv-1', status: 'pending_approval' }, error: null }],
      services: [{ data: { plan_type: 'Plan inexistente', price: 5 }, error: null }],
    });

    const result = await approvePayment('sub-1');

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/no es reconocido/i);
  });

  it('on first approval, activates without recalculating next_renewal (no double-add days)', async () => {
    const createdAt = new Date('2026-08-01T00:00:00.000Z');
    const firstCycleExpiry = calculateNextRenewal({
      isFirstApproval: true,
      currentExpiry: null,
      durationDays: 30,
      approvalDate: createdAt,
    });

    mockSupabase = createSupabaseMock({
      subscriptions: [
        {
          data: {
            id: 'sub-1',
            service_id: 'srv-1',
            status: 'pending_approval',
            created_at: createdAt.toISOString(),
            next_renewal: firstCycleExpiry.toISOString(),
            last_renewal: null,
            renewal_requested_at: null,
            user_id: 'user-1',
            custom_price: null,
          },
          error: null,
        },
        { data: { user_id: 'user-1', service_name: 'Netflix' }, error: null },
      ],
      services: [{ data: { plan_type: '1 Mes', price: 5 }, error: null }],
      payment_history: [{ data: null, error: null, count: 0 }, { data: null, error: null }],
      combo_subscription_items: [{ data: [], error: null }],
      orders: [{ data: null, error: null }],
    });

    let capturedUpdatePayload: Record<string, unknown> | null = null;
    mockSupabase.captureSubscriptionsUpdate((payload) => {
      capturedUpdatePayload = payload;
    });

    const result = await approvePayment('sub-1');

    expect(result).toEqual({ ok: true });
    expect(capturedUpdatePayload).toEqual({ status: 'active' });
  });

  it('on renewal, extends next_renewal from the current expiry and clears renewal_requested_at', async () => {
    // Vigente a 10 días de "ahora" para quedar dentro del rango sano que
    // valida approvePayment (rechaza fechas a más de 5 años).
    const currentExpiry = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);

    mockSupabase = createSupabaseMock({
      subscriptions: [
        {
          data: {
            id: 'sub-1',
            service_id: 'srv-1',
            status: 'pending_approval',
            created_at: new Date('2026-01-01T00:00:00.000Z').toISOString(),
            next_renewal: currentExpiry.toISOString(),
            last_renewal: null,
            renewal_requested_at: '2026-08-09T00:00:00.000Z',
            user_id: 'user-1',
            custom_price: null,
          },
          error: null,
        },
        { data: { user_id: 'user-1', service_name: 'Netflix' }, error: null },
      ],
      services: [{ data: { plan_type: '1 Mes', price: 5 }, error: null }],
      payment_history: [{ data: null, error: null, count: 1 }, { data: null, error: null }],
      combo_subscription_items: [{ data: [], error: null }],
      orders: [{ data: null, error: null }],
    });

    let capturedUpdatePayload: Record<string, unknown> | null = null;
    mockSupabase.captureSubscriptionsUpdate((payload) => {
      capturedUpdatePayload = payload;
    });

    const result = await approvePayment('sub-1');

    expect(result).toEqual({ ok: true });
    expect(capturedUpdatePayload).not.toBeNull();
    expect(capturedUpdatePayload!.renewal_requested_at).toBeNull();
    expect(new Date(capturedUpdatePayload!.next_renewal as string).getTime()).toBeGreaterThan(currentExpiry.getTime());
  });

  it('does not register a duplicate payment when a concurrent call already activated the subscription', async () => {
    // Ambos llamados concurrentes leen status "pending_approval" en STEP 1 y
    // pasan el guard de STEP 1.5. El primero en escribir gana el update
    // condicionado por status; este test simula ser el segundo: su update
    // (filtrado por `.eq('status', 'pending_approval')`) no afecta filas
    // porque el otro llamado ya puso el status en "active".
    mockSupabase = createSupabaseMock({
      subscriptions: [
        {
          data: {
            id: 'sub-1',
            service_id: 'srv-1',
            status: 'pending_approval',
            created_at: new Date('2026-01-01T00:00:00.000Z').toISOString(),
            next_renewal: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
            last_renewal: null,
            renewal_requested_at: null,
            user_id: 'user-1',
            custom_price: null,
          },
          error: null,
        },
        { data: null, error: null }, // STEP 7: update condicional no afecta filas
        { data: { status: 'active' }, error: null }, // recheck: la otra llamada ya activó
      ],
      services: [{ data: { plan_type: '1 Mes', price: 5 }, error: null }],
      payment_history: [{ data: null, error: null, count: 0 }],
    });

    const result = await approvePayment('sub-1');

    expect(result).toEqual({ ok: true });
    // payment_history solo debió consultarse una vez (el conteo de STEP 4);
    // no debió insertar un pago duplicado, ni marcar la orden completada.
    expect(mockSupabase.fromCalls.filter((t) => t === 'payment_history')).toHaveLength(1);
    expect(mockSupabase.fromCalls).not.toContain('orders');
  });
});
