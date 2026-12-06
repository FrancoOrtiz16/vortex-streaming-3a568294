import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StockSection } from './StockSection';

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc, from } }));
vi.mock('@/hooks/admin/useRealtimeRefresh', () => ({ useRealtimeRefresh: vi.fn() }));
vi.mock('./PendingAutomaticDeliveries', () => ({ PendingAutomaticDeliveries: () => null }));
vi.mock('./StoreProductsStockPanel', () => ({ StoreProductsStockPanel: () => null }));

it('shows editable profiles and the suggested cost before creating stock, then saves them in the same call', async () => {
  rpc.mockImplementation(async (name: string) => ({ data: name === 'admin_create_stock_account' ? 'account-id' : [], error: null }));
  from.mockImplementation((table: string) => ({
    select: () => table === 'services' ? {
      order: async () => ({ data: [{ id: 'plan-id', name: 'Prime Video Perfil', plan_type: '1 Mes' }], error: null }),
    } : table === 'providers' ? {
      eq: () => ({ order: async () => ({ data: [{
        id: 'supplier-id', name: 'Proveedor', product_name: 'Prime Video', service_id: 'plan-id',
        cost_per_account: 2, profiles_per_account: 6,
      }], error: null }) }),
    } : Promise.resolve({ data: [], error: null }),
  }));

  render(<StockSection />);
  fireEvent.click(screen.getByRole('button', { name: 'Nueva cuenta' }));
  const drawer = within(screen.getByRole('dialog'));
  expect(drawer.getByLabelText('Nombre del perfil 1')).toBeInTheDocument();
  expect(drawer.getByLabelText('Monto pagado')).toBeInTheDocument();
  await drawer.findByRole('option', { name: 'Prime Video Perfil' });
  fireEvent.change(drawer.getByLabelText('Servicio de Stock'), { target: { value: 'Prime Video Perfil' } });

  expect(drawer.getByLabelText('Perfiles totales')).toHaveValue(6);
  expect(drawer.getByLabelText('Proveedor del catálogo')).toHaveValue('supplier-id');
  expect(drawer.getByLabelText('Monto pagado')).toHaveValue(2);
  expect(drawer.getByLabelText('Servicio vinculado')).toHaveValue('plan-id');
  expect(drawer.getByText('Costo por perfil: 0.33 USD')).toBeInTheDocument();
  expect(rpc.mock.calls.some(([name]) => name === 'admin_create_stock_account')).toBe(false);

  fireEvent.change(drawer.getByPlaceholderText('email@servicio.com'), { target: { value: 'stock@example.com' } });
  fireEvent.change(drawer.getByLabelText('Nombre del perfil 6'), { target: { value: 'Perfil de prueba' } });
  fireEvent.change(drawer.getByLabelText('Estado del perfil 6'), { target: { value: 'blocked' } });
  fireEvent.click(drawer.getByRole('button', { name: /^Guardar$/ }));

  await waitFor(() => expect(rpc).toHaveBeenCalledWith('admin_create_stock_account', expect.objectContaining({
    p_request_id: expect.any(String),
    p_account: expect.objectContaining({ credential_email: 'stock@example.com', service_name: 'Prime Video Perfil' }),
    p_profiles: expect.arrayContaining([{ name: 'Perfil de prueba', blocked: true }]),
    p_purchase: { profile_slot: null, amount: 2, currency: 'USD', usd_rate: 1, provider: 'Proveedor',
      supplier_id: 'supplier-id', service_id: 'plan-id' },
  })));
  expect(rpc.mock.calls.some(([name]) => ['upsert_provider_account', 'admin_save_provider_profiles', 'admin_save_stock_purchase'].includes(name))).toBe(false);
});
