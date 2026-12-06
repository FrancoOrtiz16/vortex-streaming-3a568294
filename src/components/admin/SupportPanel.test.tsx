import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { SupportPanel } from './SupportPanel';

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));

function CurrentPage() {
  const { pathname } = useLocation();
  return <output aria-label="Ruta">{pathname}</output>;
}

describe('SupportPanel', () => {
  it.each(['/admin-access/providers', '/admin-access/settings'])('redirects restricted routes to the operating queue (%s)', async (path) => {
    const query = { select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: [], error: null }) };
    from.mockClear().mockReturnValue(query);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[path]}>
          <SupportPanel userId="support-test" onSignOut={async () => {}} />
          <CurrentPage />
        </MemoryRouter>
      </QueryClientProvider>,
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
