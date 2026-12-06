import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import AdminAccess from './AdminAccess';

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabaseFunctionsUrl: 'https://example.test/functions/v1',
  supabase: {
    from,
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

describe('AdminAccess support routes', () => {
  it.each(['/admin-access/providers', '/admin-access/settings'])('redirects restricted routes to the operating queue (%s)', async (path) => {
    const query = { select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: [], error: null }) };
    from.mockClear().mockReturnValue(query);
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin-access/*" element={<AdminAccess />} />
        </Routes>
        <CurrentPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(screen.getByLabelText('Ruta')).toHaveTextContent('/admin-access/orders');
    const navigation = within(screen.getByRole('navigation', { name: 'Secciones de soporte' }));
    expect(navigation.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Pedidos pendientes', 'Comprobantes', 'Suscripciones', 'Recargas Gaming', 'Gestión de Clientes',
    ]);
    await screen.findByText('No hay registros en esta vista.');
    expect(from.mock.calls).toEqual([['orders']]);
  });
});
