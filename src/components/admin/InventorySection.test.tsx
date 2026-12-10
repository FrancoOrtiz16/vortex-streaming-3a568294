import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { InventorySection } from './InventorySection';

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
vi.mock('@/hooks/admin/useRealtimeRefresh', () => ({ useRealtimeRefresh: vi.fn() }));
vi.mock('@/lib/servicePricePromotions', () => ({ fetchPromoRegularPrices: async () => ({}) }));
vi.mock('@/lib/serviceTerms', () => ({
  defaultServiceTerms: () => '',
  fetchServiceTermsMap: async () => ({ map: {}, available: true }),
}));
vi.mock('@/lib/shop/servicesStore', () => ({ refetchServices: vi.fn() }));
vi.mock('@/lib/resellerPriceChangeNotice', () => ({ notifyResellersOfServicePriceChange: vi.fn() }));
vi.mock('./ProviderSubmissionsPanel', () => ({ ProviderSubmissionsPanel: () => null }));
vi.mock('./ComboServiceManager', () => ({ default: () => null }));

afterEach(() => vi.unstubAllGlobals());

function mockInventory(category: string) {
  const categories = [
    { id: 'streaming-id', name: 'Streaming', sort_order: 1 },
    { id: 'combos-id', name: 'Combos', sort_order: 2 },
  ];
  let service = {
    id: 'plan-id', name: 'Plan de prueba', category, price: 4, sort_order: 0,
    is_available: true, is_upcoming: false, plan_type: '1 Mes', image_scale: 100, image_url: '/logo192.png',
  };
  const update = vi.fn((payload: Partial<typeof service>) => ({
    eq: async () => {
      service = { ...service, ...payload };
      return { data: null, error: null };
    },
  }));
  from.mockImplementation((table: string) => ({
    select: (columns: string) => {
      const result = Promise.resolve({
        data: table === 'categories' ? categories : columns.includes('manual_out_of_stock') ? [] : [{ ...service }],
        error: null,
      });
      return Object.assign(result, { eq: () => result, order: () => result });
    },
    update,
  }));
  return update;
}

it('saves the catalog category name and shows it when reopening a plan', async () => {
  const update = mockInventory('streaming-id');
  render(<InventorySection />);
  const edit = await screen.findByRole('button', { name: 'Editar' });
  fireEvent.click(edit);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('combobox', { name: 'Categoría' })).toHaveValue('Streaming');
  fireEvent.change(dialog.getByRole('combobox', { name: 'Categoría' }), { target: { value: 'Combos' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Guardar' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ category: 'Combos' }));
  expect(within(screen.getByRole('article')).getByText('Combos')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  expect(screen.getByRole('combobox', { name: 'Categoría' })).toHaveValue('Combos');
});

it('previews the combo image scale before saving and restores the saved scale when reopened', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const update = mockInventory('Combos');
  render(<InventorySection />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: /Más opciones/ }));
  const slider = dialog.getByRole('slider', { name: 'Escala de imagen' });
  const preview = dialog.getByRole('img', { name: 'Vista previa de la imagen' });
  expect(preview).toHaveStyle({ transform: 'scale(1)' });

  fireEvent.keyDown(slider, { key: 'Home' });
  expect(preview).toHaveStyle({ transform: 'scale(0.5)' });
  const maxScale = Number(slider.getAttribute('aria-valuemax'));
  fireEvent.keyDown(slider, { key: 'End' });
  expect(preview).toHaveStyle({ transform: `scale(${maxScale / 100})` });
  expect(update).not.toHaveBeenCalled();

  fireEvent.click(dialog.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ image_scale: maxScale }));
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  expect(screen.getByRole('slider', { name: 'Escala de imagen' })).toHaveAttribute('aria-valuenow', String(maxScale));
});
