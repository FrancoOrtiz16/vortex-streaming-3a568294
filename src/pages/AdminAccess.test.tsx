import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import AdminAccess from './AdminAccess';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabaseFunctionsUrl: 'https://example.test/functions/v1',
  supabase: {
    from,
    rpc,
    auth: { mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' } }) } },
  },
}));
vi.mock('@/hooks/useAuth', () => {
  const supportUser = { id: 'support-test' };
  return {
    useAuth: () => ({ user: supportUser, loading: false, isAdmin: false, isSupport: true, isBanned: false, signOut: vi.fn() }),
  };
});

function CurrentPage() {
  const { pathname } = useLocation();
  return <output aria-label="Ruta">{pathname}</output>;
}

function renderSupport(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin-access/*" element={<AdminAccess />} />
      </Routes>
      <CurrentPage />
    </MemoryRouter>,
  );
}

describe('AdminAccess support routes', () => {
  it.each(['/admin-access/providers', '/admin-access/settings'])('redirects restricted routes to the operating queue (%s)', async (path) => {
    const query = { select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: [], error: null }) };
    from.mockClear().mockReturnValue(query);
    renderSupport(path);

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(screen.getByLabelText('Ruta')).toHaveTextContent('/admin-access/orders');
    const navigation = within(screen.getByRole('navigation', { name: 'Secciones del panel' }));
    expect(navigation.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Pedidos pendientes', 'Comprobantes', 'Suscripciones', 'Recargas Gaming', 'Gestión de Clientes',
    ]);
    const mobileNav = within(screen.getByRole('navigation', { name: 'Navegación rápida del panel', hidden: true }));
    expect(mobileNav.getAllByRole('link', { hidden: true }).map((link) => link.getAttribute('href'))).toEqual([
      '/admin-access/orders', '/admin-access/receipts', '/admin-access/subscriptions', '/admin-access/gaming-orders',
    ]);
    await screen.findByText('No hay registros en esta vista.');
    expect(from.mock.calls).toEqual([['orders']]);
  });

  it('lets support complete a pending order from the shared dashboard table', async () => {
    const order = {
      id: 'order-test', user_id: 'customer-test', product_name: 'Plataforma de prueba',
      customer_email: 'cliente@example.test', status: 'pending', created_at: '2026-12-06T14:00:00Z',
    };
    const query = {
      select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValueOnce({ data: [order], error: null }).mockResolvedValue({ data: [], error: null }),
    };
    from.mockClear().mockReturnValue(query);
    rpc.mockClear().mockResolvedValue({ data: null, error: null });

    renderSupport('/admin-access/orders');

    const table = await screen.findByRole('table', { name: 'Pedidos pendientes' });
    expect(within(table).getByText('Plataforma de prueba')).toBeInTheDocument();
    fireEvent.click(within(table).getByRole('button', { name: 'Completar pedido' }));
    const dialog = screen.getByRole('dialog', { name: 'Plataforma de prueba' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => expect(rpc).toHaveBeenCalledWith('support_operate', {
      p_action: 'complete_order', p_id: 'order-test', p_detail: {},
    }));
    expect(await screen.findByText('No hay registros en esta vista.')).toBeInTheDocument();
  });
});
