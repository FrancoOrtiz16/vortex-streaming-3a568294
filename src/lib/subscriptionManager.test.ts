import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createNewSubscriptionInstance } from './subscriptionManager';
import { supabase } from '@/integrations/supabase/client';
import { fetchProfileWhatsAppPhone } from '@/lib/profilePhone';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: { getUser: vi.fn() },
    from: vi.fn(),
  },
}));

vi.mock('@/lib/profilePhone', () => ({
  fetchProfileWhatsAppPhone: vi.fn(),
}));

describe('createNewSubscriptionInstance', () => {
  const authGetUserMock = vi.mocked(supabase.auth.getUser);
  const fetchProfileWhatsAppPhoneMock = vi.mocked(fetchProfileWhatsAppPhone);
  const fromMock = vi.mocked(supabase.from);

  beforeEach(() => {
    vi.clearAllMocks();
    authGetUserMock.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null } as any);
    fetchProfileWhatsAppPhoneMock.mockResolvedValue('+584121234567');
  });

  it('debe detenerse y no insertar si el servicio no tiene plan_type configurado', async () => {
    const serviceQueryBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      ilike: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { id: 'service-1', plan_type: null }, error: null }),
    };
    const insertBuilder = {
      select: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { id: 'sub-1' }, error: null }),
    };
    const insertFn = vi.fn().mockReturnValue(insertBuilder);

    fromMock.mockImplementation((table: string) => {
      if (table === 'services') return serviceQueryBuilder as any;
      if (table === 'subscriptions') return { insert: insertFn } as any;
      return {} as any;
    });

    const result = await createNewSubscriptionInstance({
      userId: 'user-1',
      serviceName: 'Netflix',
      serviceId: 'service-1',
      status: 'pending_approval',
    });

    expect(result.error?.message).toContain('Tipo de Plan configurado');
    expect(insertFn).not.toHaveBeenCalled();
  });
});
