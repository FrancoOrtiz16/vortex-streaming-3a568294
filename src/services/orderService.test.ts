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
  const inserts: Array<{ table: string; payload: any }> = [];
  let onSubscriptionsUpdate: ((payload: Record<string, unknown>) => void) | null = null;

  function createChain(table: string, result: { data?: any; error?: any; count?: number }) {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      not: () => chain,
      gte: () => chain,
      in: () => chain,
      ilike: () => chain,
      order: () => chain,
      limit: () => chain,
      update: (payload: Record<string, unknown>) => {
        if (table === 'subscriptions') onSubscriptionsUpdate?.(payload);
        return chain;
      },
      insert: (payload: any) => {
        inserts.push({ table, payload });
        return chain;
      },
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
    inserts,
    captureSubscriptionsUpdate(cb: (payload: Record<string, unknown>) => void) {
      onSubscriptionsUpdate = cb;
    },
  };
}

let mockSupabase: ReturnType<typeof createSupabaseMock>;

let mockRpcResult: { data: unknown; error: unknown } = { data: null, error: null };

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (...args: any[]) => mockSupabase.from(...(args as [string])),
    rpc: () => Promise.resolve(mockRpcResult),
  },
}));

describe('approvePayment', () => {
  beforeEach(() => {
    mockSupabase = createSupabaseMock({});
    mockRpcResult = { data: null, error: null };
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
        // fetchPurchaseDays: comprada con los días del plan.
        { data: { purchase_days: null }, error: null },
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
        // fetchPurchaseDays: comprada con los días del plan.
        { data: { purchase_days: null }, error: null },
        { data: { user_id: 'user-1', service_name: 'Netflix' }, error: null },
      ],
      services: [{ data: { plan_type: '1 Mes', price: 5 }, error: null }],
      // STEP 4 (conteo) → STEP 4.5 (tiempo elegido: ninguno) → insert del pago.
      payment_history: [{ data: null, error: null, count: 1 }, { data: [], error: null }, { data: null, error: null }],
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
        { data: { purchase_days: null }, error: null }, // fetchPurchaseDays
        { data: null, error: null }, // STEP 7: update condicional no afecta filas
        { data: { status: 'active' }, error: null }, // recheck: la otra llamada ya activó
      ],
      services: [{ data: { plan_type: '1 Mes', price: 5 }, error: null }],
      payment_history: [{ data: null, error: null, count: 0 }],
    });

    const result = await approvePayment('sub-1');

    expect(result).toEqual({ ok: true });
    // No debió insertar un pago duplicado en payment_history (solo lo leyó:
    // conteo de STEP 4 y tiempo elegido de STEP 4.5), ni marcar la orden
    // completada.
    expect(mockSupabase.inserts.filter((i) => i.table === 'payment_history')).toHaveLength(0);
    expect(mockSupabase.fromCalls).not.toContain('orders');
  });

  it('on renewal with a different time chosen in the cart, adds that plan\'s days and records its price', async () => {
    const currentExpiry = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);

    mockSupabase = createSupabaseMock({
      subscriptions: [
        {
          data: {
            id: 'sub-1',
            service_id: 'srv-1mes',
            status: 'pending_approval',
            created_at: new Date('2026-01-01T00:00:00.000Z').toISOString(),
            next_renewal: currentExpiry.toISOString(),
            last_renewal: null,
            renewal_requested_at: '2026-08-09T00:00:00.000Z',
            user_id: 'user-1',
            custom_price: 5,
          },
          error: null,
        },
        // fetchPurchaseDays: comprada con los días del plan.
        { data: { purchase_days: null }, error: null },
        { data: { user_id: 'user-1', service_name: 'Netflix' }, error: null },
      ],
      services: [
        { data: { plan_type: '1 Mes', price: 5 }, error: null },
        { data: { id: 'srv-15d', plan_type: '15 días', duration_days: 15, price: 3, promo_regular_price: null }, error: null },
      ],
      payment_history: [
        { data: null, error: null, count: 1 },
        { data: [{ renewal_days: 15, renewal_service_id: 'srv-15d' }], error: null },
        { data: null, error: null },
      ],
      user_roles: [{ data: [{ role: 'user' }], error: null }],
      combo_subscription_items: [{ data: [], error: null }],
      orders: [{ data: null, error: null }],
    });

    let capturedUpdatePayload: Record<string, unknown> | null = null;
    mockSupabase.captureSubscriptionsUpdate((payload) => {
      capturedUpdatePayload = payload;
    });

    const result = await approvePayment('sub-1');

    expect(result).toEqual({ ok: true });
    const expected15 = calculateNextRenewal({ isFirstApproval: false, currentExpiry, durationDays: 15 });
    expect(capturedUpdatePayload!.next_renewal).toBe(expected15.toISOString());
    // La suscripción conserva su plan: no se toca service_id.
    expect(capturedUpdatePayload).not.toHaveProperty('service_id');
    const approvedRow = mockSupabase.inserts.find((i) => i.table === 'payment_history')?.payload;
    expect(approvedRow).toMatchObject({ amount: 3, is_renewal: true, renewal_days: 15, renewal_service_id: 'srv-15d' });
  });

  it('on renewal with a time that is not in the catalog, adds those days and charges proportionally to the plan', async () => {
    const currentExpiry = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);

    mockSupabase = createSupabaseMock({
      subscriptions: [
        {
          data: {
            id: 'sub-1',
            service_id: 'srv-1mes',
            status: 'pending_approval',
            created_at: new Date('2026-01-01T00:00:00.000Z').toISOString(),
            next_renewal: currentExpiry.toISOString(),
            last_renewal: null,
            renewal_requested_at: '2026-08-09T00:00:00.000Z',
            user_id: 'user-1',
            custom_price: 5,
          },
          error: null,
        },
        // fetchPurchaseDays: comprada con los días del plan.
        { data: { purchase_days: null }, error: null },
        { data: { user_id: 'user-1', service_name: 'Netflix' }, error: null },
      ],
      services: [
        { data: { plan_type: '1 Mes', price: 5 }, error: null },
        // Sin variante de 3 meses: el precio sale del plan de la suscripción.
        { data: { id: 'srv-1mes', plan_type: '1 Mes', duration_days: 30, price: 5, promo_regular_price: null }, error: null },
      ],
      payment_history: [
        { data: null, error: null, count: 1 },
        { data: [{ renewal_days: 90, renewal_service_id: null }], error: null },
        { data: null, error: null },
      ],
      user_roles: [{ data: [{ role: 'user' }], error: null }],
      combo_subscription_items: [{ data: [], error: null }],
      orders: [{ data: null, error: null }],
    });

    let capturedUpdatePayload: Record<string, unknown> | null = null;
    mockSupabase.captureSubscriptionsUpdate((payload) => {
      capturedUpdatePayload = payload;
    });

    const result = await approvePayment('sub-1');

    expect(result).toEqual({ ok: true });
    const expected90 = calculateNextRenewal({ isFirstApproval: false, currentExpiry, durationDays: 90 });
    expect(capturedUpdatePayload!.next_renewal).toBe(expected90.toISOString());
    const approvedRow = mockSupabase.inserts.find((i) => i.table === 'payment_history')?.payload;
    expect(approvedRow).toMatchObject({ amount: 15, renewal_days: 90, renewal_service_id: null });
  });

  it('on renewal without a variant in the payment, still uses the catalog price when that time exists', async () => {
    const currentExpiry = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    mockRpcResult = { data: 'srv-3m', error: null };

    mockSupabase = createSupabaseMock({
      subscriptions: [
        {
          data: {
            id: 'sub-1',
            service_id: 'srv-1mes',
            status: 'pending_approval',
            created_at: new Date('2026-01-01T00:00:00.000Z').toISOString(),
            next_renewal: currentExpiry.toISOString(),
            last_renewal: null,
            renewal_requested_at: '2026-08-09T00:00:00.000Z',
            user_id: 'user-1',
            custom_price: 5,
          },
          error: null,
        },
        // fetchPurchaseDays: comprada con los días del plan.
        { data: { purchase_days: null }, error: null },
        { data: { user_id: 'user-1', service_name: 'Netflix' }, error: null },
      ],
      services: [
        { data: { plan_type: '1 Mes', price: 5 }, error: null },
        // Variante de 3 meses configurada a $14 (no $15 proporcional).
        { data: { id: 'srv-3m', plan_type: '3 Meses', duration_days: 90, price: 14, promo_regular_price: null }, error: null },
      ],
      payment_history: [
        { data: null, error: null, count: 1 },
        { data: [{ renewal_days: 90, renewal_service_id: null }], error: null },
        { data: null, error: null },
      ],
      user_roles: [{ data: [{ role: 'user' }], error: null }],
      combo_subscription_items: [{ data: [], error: null }],
      orders: [{ data: null, error: null }],
    });

    const result = await approvePayment('sub-1');

    expect(result).toEqual({ ok: true });
    const approvedRow = mockSupabase.inserts.find((i) => i.table === 'payment_history')?.payload;
    expect(approvedRow).toMatchObject({ amount: 14, renewal_days: 90, renewal_service_id: 'srv-3m' });
  });

  it('on first approval of a purchase for a time that is not the plan, does not take it as a renewal', async () => {
    const createdAt = new Date('2026-08-01T00:00:00.000Z');
    // Plan de 1 mes comprado por 15 días (purchase_days): el primer ciclo
    // vence a los 15 días, no a los 30.
    const firstCycleExpiry = calculateNextRenewal({
      isFirstApproval: true,
      currentExpiry: null,
      durationDays: 15,
      approvalDate: createdAt,
    });

    mockSupabase = createSupabaseMock({
      subscriptions: [
        {
          data: {
            id: 'sub-1',
            service_id: 'srv-1mes',
            status: 'pending_approval',
            created_at: createdAt.toISOString(),
            next_renewal: firstCycleExpiry.toISOString(),
            last_renewal: null,
            renewal_requested_at: null,
            user_id: 'user-1',
            custom_price: 2.5,
          },
          error: null,
        },
        { data: { purchase_days: 15 }, error: null },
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
    const approvedRow = mockSupabase.inserts.find((i) => i.table === 'payment_history')?.payload;
    expect(approvedRow).toMatchObject({ amount: 2.5, is_renewal: false });
  });

  it('on renewal with the plan of a subscription bought for another time, records the plan price, not custom_price', async () => {
    const currentExpiry = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);

    mockSupabase = createSupabaseMock({
      subscriptions: [
        {
          data: {
            id: 'sub-1',
            service_id: 'srv-1mes',
            status: 'pending_approval',
            created_at: new Date('2026-01-01T00:00:00.000Z').toISOString(),
            next_renewal: currentExpiry.toISOString(),
            last_renewal: null,
            renewal_requested_at: '2026-08-09T00:00:00.000Z',
            user_id: 'user-1',
            // Precio de los 18 meses con que se compró.
            custom_price: 90,
          },
          error: null,
        },
        { data: { purchase_days: 540 }, error: null },
        { data: { user_id: 'user-1', service_name: 'Netflix' }, error: null },
      ],
      services: [
        { data: { plan_type: '1 Mes', price: 5 }, error: null },
        { data: { id: 'srv-1mes', plan_type: '1 Mes', duration_days: 30, price: 5, promo_regular_price: null }, error: null },
      ],
      payment_history: [
        { data: null, error: null, count: 1 },
        { data: [], error: null },
        { data: null, error: null },
      ],
      user_roles: [{ data: [{ role: 'user' }], error: null }],
      combo_subscription_items: [{ data: [], error: null }],
      orders: [{ data: null, error: null }],
    });

    let capturedUpdatePayload: Record<string, unknown> | null = null;
    mockSupabase.captureSubscriptionsUpdate((payload) => {
      capturedUpdatePayload = payload;
    });

    const result = await approvePayment('sub-1');

    expect(result).toEqual({ ok: true });
    const expected30 = calculateNextRenewal({ isFirstApproval: false, currentExpiry, durationDays: 30 });
    expect(capturedUpdatePayload!.next_renewal).toBe(expected30.toISOString());
    const approvedRow = mockSupabase.inserts.find((i) => i.table === 'payment_history')?.payload;
    expect(approvedRow).toMatchObject({ amount: 5, is_renewal: true });
  });
});
