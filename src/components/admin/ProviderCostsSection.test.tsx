import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { ProviderCostsSection } from './ProviderCostsSection';

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), realtime: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }));
vi.mock('@/hooks/admin/useRealtimeRefresh', () => ({ useRealtimeRefresh: mocks.realtime }));
vi.mock('@/lib/servicePricePromotions', () => ({ fetchPromoRegularPrices: async () => ({}) }));
vi.mock('./StockCostReconciliation', () => ({ StockCostReconciliation: () => null }));

it('refreshes the linked profile margin when an approved payment changes', async () => {
  const cost = {
    id: 'canva-cost', service_name: 'Canva', tipo: 'profile', linked_subscription_id: 'canva-sub',
    cost_per_account: 2, profiles_per_account: 1, sale_price_per_profile: 5, is_active: true,
  };
  mocks.from.mockImplementation((table: string) => ({
    select: (columns: string) => {
      const result = Promise.resolve({
        data: table === 'provider_costs' && columns !== 'account_email' ? [{ ...cost }] : [],
        error: null,
      });
      return Object.assign(result, { eq: () => result, order: () => result });
    },
  }));
  let latest = {
    cost_id: cost.id, subscription_id: cost.linked_subscription_id, subscription_status: 'active',
    payment_id: 'purchase', revenue_usd: 5, applied_cost_usd: null as number | null,
    is_renewal: false, is_combo_component: false, approved_at: '2026-12-01T04:00:00Z',
  };
  mocks.rpc.mockImplementation((name: string) => {
    if (name === 'admin_provider_profile_payments') {
      return { abortSignal: async () => ({ data: [latest], error: null }) };
    }
    return Promise.resolve({ data: [], error: null });
  });

  render(<MemoryRouter><ProviderCostsSection /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
  const table = within(screen.getByRole('table'));
  expect(await table.findByText('+$3.00')).toBeInTheDocument();

  const [, tables, refresh] = mocks.realtime.mock.lastCall!;
  expect(tables).toContain('payment_history');
  latest = {
    ...latest, payment_id: 'renewal', revenue_usd: 2.50, applied_cost_usd: 2.10,
    is_renewal: true, approved_at: '2026-12-06T04:00:00Z',
  };
  await act(async () => { refresh(); });

  expect(await table.findByText('+$0.40')).toBeInTheDocument();
  expect(table.getByText('Última renovación aprobada')).toBeInTheDocument();
  expect(table.queryByText('+$3.00')).not.toBeInTheDocument();
});
