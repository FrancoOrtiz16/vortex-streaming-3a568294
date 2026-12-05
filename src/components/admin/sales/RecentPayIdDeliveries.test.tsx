import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PendingAutomaticDeliveries } from '../PendingAutomaticDeliveries';
import { RecentPayIdDeliveries } from './RecentPayIdDeliveries';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));

it('keeps actionable payments in stock and loads completed deliveries only when the history is opened', async () => {
  rpc.mockImplementation(async (name: string) => ({
    error: null,
    data: name === 'admin_pending_automatic_deliveries'
      ? [{ payment_id: 'pending', amount: 1, currency: 'USDT', delivery_status: 'pending' }]
      : [{ payment_id: 'recent', amount: 2, currency: 'USDT', is_renewal: true, paid_at: '2026-12-03T19:00:00Z' }],
  }));

  render(<><PendingAutomaticDeliveries /><RecentPayIdDeliveries /></>);

  expect(await screen.findByText('Pagos pendientes de atención')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reintentar entrega' })).toBeInTheDocument();
  expect(rpc).not.toHaveBeenCalledWith('admin_recent_binance_transfer_deliveries');
  expect(screen.queryByText('Renovación completada')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Historial Pay ID' }));

  const history = await screen.findByRole('dialog', { name: 'Entregas recientes por Pay ID' });
  expect(await within(history).findByText('Renovación completada')).toBeInTheDocument();
  expect(within(history).getByText('2 USDT')).toBeInTheDocument();
  expect(rpc).toHaveBeenCalledWith('admin_recent_binance_transfer_deliveries');
});
