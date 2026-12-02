import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BinanceMerchantCheckout } from './BinanceMerchantCheckout';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));

describe('BinanceMerchantCheckout', () => {
  beforeEach(() => {
    localStorage.clear();
    invoke.mockReset();
  });

  it('resumes a confirmed payment and retries delivery using the same payment ID', async () => {
    const id = '00000000-0000-0000-0000-000000000030';
    const onDelivered = vi.fn();
    const onLockChange = vi.fn();
    localStorage.setItem('vortex:binance-checkout:buyer', JSON.stringify({ id, cart: '[]' }));
    invoke
      .mockResolvedValueOnce({ data: { status: 'paid', delivery: 'pending' }, error: null })
      .mockResolvedValueOnce({ data: { status: 'paid', delivery: 'delivered' }, error: null });
    render(<BinanceMerchantCheckout userId="buyer" total={10} items={[]} eligible={false}
      onDelivered={onDelivered} onLockChange={onLockChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Verificar pago' }));
    await screen.findByText('Pago confirmado · entrega pendiente');
    expect(onLockChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar entrega' }));

    await waitFor(() => expect(onDelivered).toHaveBeenCalledWith(true));
    expect(invoke.mock.calls).toEqual([
      ['binance-pay-verify', { body: { paymentId: id, retryDelivery: true } }],
      ['binance-pay-verify', { body: { paymentId: id, retryDelivery: true } }],
    ]);
    expect(localStorage.getItem('vortex:binance-checkout:buyer')).toBeNull();
  });
});
