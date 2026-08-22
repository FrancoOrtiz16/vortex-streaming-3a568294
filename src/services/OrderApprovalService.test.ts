import { describe, expect, it, vi } from 'vitest';

const updateMock = vi.fn();
const eqMock = vi.fn();
const selectMock = vi.fn();
const fromMock = vi.fn((_table: string) => ({ update: updateMock }));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: (...args: any[]) => fromMock(...(args as [string])) },
}));

import { approveOrderPayment } from './OrderApprovalService';

describe('approveOrderPayment', () => {
  it('rejects an empty orderId without touching supabase', async () => {
    const result = await approveOrderPayment('');

    expect(result).toEqual({ data: null, error: { message: 'Order id is required' } });
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('updates the order status to Aprobado/Confirmado', async () => {
    updateMock.mockReturnValue({ eq: eqMock });
    eqMock.mockReturnValue({ select: selectMock });
    selectMock.mockResolvedValue({ data: [{ id: 'order-1', status: 'Aprobado/Confirmado' }], error: null });

    const result = await approveOrderPayment('order-1');

    expect(fromMock).toHaveBeenCalledWith('orders');
    expect(updateMock).toHaveBeenCalledWith({ status: 'Aprobado/Confirmado' });
    expect(eqMock).toHaveBeenCalledWith('id', 'order-1');
    expect(result.data).toEqual([{ id: 'order-1', status: 'Aprobado/Confirmado' }]);
    expect(result.error).toBeNull();
  });
});
