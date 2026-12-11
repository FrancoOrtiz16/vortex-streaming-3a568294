import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminAccess from './AdminAccess';

const { from, rpc, channel, createSignedUrl } = vi.hoisted(() => ({
  from: vi.fn(), rpc: vi.fn(), channel: vi.fn(), createSignedUrl: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabaseFunctionsUrl: 'https://example.test/functions/v1',
  supabase: {
    from,
    rpc,
    channel,
    removeChannel: vi.fn(),
    storage: { from: () => ({ createSignedUrl }) },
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

const defaultSections = ['overview', 'orders', 'receipts', 'gaming-orders', 'subscriptions', 'customers'];
const emptyWorkspace = { orders: 0, receipts: 0, restock: 0, gaming: 0, priority: [] };

beforeEach(() => {
  from.mockReset();
  rpc.mockReset().mockImplementation(async (name) => ({ data: name === 'support_my_sections' ? defaultSections : name === 'support_workspace' ? emptyWorkspace : [], error: null }));
  channel.mockReset().mockReturnValue({ on: vi.fn().mockReturnThis(), subscribe: vi.fn() });
});

describe('AdminAccess support routes', () => {
  it.each(['/admin-access/providers', '/admin-access/settings'])('redirects restricted routes to the operating queue (%s)', async (path) => {
    renderSupport(path);

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido');
    expect(screen.getByLabelText('Ruta')).toHaveTextContent('/admin-access/overview');
    const navigation = within(screen.getByRole('navigation', { name: 'Secciones del panel' }));
    expect(navigation.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Inicio', 'Pedidos pendientes', 'Comprobantes', 'Recargas Gaming', 'Suscripciones', 'Gestión de Clientes',
    ]);
    const mobileNav = within(screen.getByRole('navigation', { name: 'Navegación rápida del panel', hidden: true }));
    expect(mobileNav.getAllByRole('link', { hidden: true }).map((link) => link.getAttribute('href'))).toEqual([
      '/admin-access/overview', '/admin-access/orders', '/admin-access/receipts', '/admin-access/gaming-orders',
    ]);
    await screen.findByText('No hay solicitudes pendientes.');
    expect(from).not.toHaveBeenCalled();
  });

  it('opens delegated read-only sections and hides queues not assigned to the operator', async () => {
    rpc.mockImplementation(async (name) => ({ data: name === 'support_my_sections' ? ['inventory'] : [
      { name: 'Netflix', category: 'Streaming', plan_type: '1 Mes', price: 4, is_available: true },
    ], error: null }));
    renderSupport('/admin-access/inventory');

    const table = await screen.findByRole('table', { name: 'Inventario' });
    expect(within(table).getByText('Netflix')).toBeInTheDocument();
    const navigation = within(screen.getByRole('navigation', { name: 'Secciones del panel' }));
    expect(navigation.getAllByRole('link').map((link) => link.textContent)).toEqual(['Inventario']);
    expect(screen.queryByRole('button', { name: 'Nuevo servicio' })).not.toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalledWith('support_workspace');
    expect(from).not.toHaveBeenCalled();
  });

  it('opens the shared panel without operational data when no sections are assigned', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    renderSupport('/admin-access/receipts');
    expect(await screen.findByText('Tu cuenta todavía no tiene acceso a secciones del panel.')).toBeInTheDocument();
    expect(screen.getByLabelText('Ruta')).toHaveTextContent('/admin-access');
    expect(from).not.toHaveBeenCalled();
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
    rpc.mockImplementation(async (name) => ({ data: name === 'support_my_sections' ? defaultSections : name === 'support_workspace' ? emptyWorkspace : null, error: null }));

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

  it('updates operational badges from the private signal and links the oldest requests to the right queue', async () => {
    const changed = {
      ...emptyWorkspace, receipts: 1, gaming: 2,
      priority: [{ kind: 'receipts', id: '00000000-0000-0000-0000-000000000003', title: 'Pago pendiente', since: '2026-12-05T13:00:00Z' }],
    };
    let workspaceReads = 0;
    rpc.mockImplementation(async (name) => ({ data: name === 'support_my_sections' ? defaultSections : workspaceReads++ === 0 ? emptyWorkspace : changed, error: null }));

    renderSupport('/admin-access');
    await screen.findByText('No hay solicitudes pendientes.');
    expect(channel).toHaveBeenCalledWith('support-operations', { config: { private: true } });
    const onChanged = channel.mock.results[0].value.on.mock.calls[0][2];
    onChanged();

    const priority = await screen.findByRole('link', { name: /Pago pendiente/ });
    expect(priority).toHaveAttribute('href', '/admin-access/receipts?focus=00000000-0000-0000-0000-000000000003');
    const navigation = within(screen.getByRole('navigation', { name: 'Secciones del panel' }));
    expect(navigation.getByRole('link', { name: 'Recargas Gaming' })).toHaveTextContent('2');
    expect(from).not.toHaveBeenCalled();
  });

  it('searches subscriptions live and puts an access in restock without sending unsaved credentials', async () => {
    const page = {
      counts: { all: 1, pending: 1, dueSoon: 0, waitingReplacement: 0, active: 0, expired: 0, cancelled: 0, unique: 1 },
      rows: [{ id: 'subscription-test', user_id: 'customer-test', service_name: 'Servicio prueba', status: 'procesando_credenciales',
        client_label: 'Cliente Especial', profile_email: 'cliente@example.test', subscription_code: 'REF-001' }],
    };
    rpc.mockImplementation(async (name) => {
      if (name === 'support_subscription_dashboard') return { data: page, error: null };
      if (name === 'support_subscription_access') return {
        data: [{ item_id: null, status: 'procesando_credenciales', access_email: '', profile_name: '', has_password: false, has_pin: false }],
        error: null,
      };
      return { data: name === 'support_my_sections' ? defaultSections : name === 'support_workspace' ? emptyWorkspace : null, error: null };
    });
    renderSupport('/admin-access/subscriptions');

    await screen.findByRole('button', { name: /Cliente Especial/ });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar' }), { target: { value: 'cliente@example.test' } });
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('support_subscription_dashboard', expect.objectContaining({ p_search: 'cliente@example.test' })));
    fireEvent.click(screen.getAllByRole('button', { name: /Pagos por aprobar/ })[0]);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('support_subscription_dashboard', expect.objectContaining({ p_filter: 'pending' })));

    fireEvent.click((await screen.findAllByRole('button', { name: 'Asignar credenciales' }))[0]);
    const dialog = within(screen.getByRole('dialog', { name: 'Servicio prueba' }));
    const password = await dialog.findByLabelText('Nueva contraseña');
    fireEvent.change(password, { target: { value: 'contraseña-sin-guardar' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Mostrar contraseña' }));
    expect(password).toHaveAttribute('type', 'text');
    fireEvent.click(dialog.getByRole('button', { name: 'Poner en reposición' }));

    await waitFor(() => expect(rpc).toHaveBeenCalledWith('support_operate', {
      p_action: 'waiting_restock', p_id: 'subscription-test', p_detail: {},
    }));
  });

  it('opens the renewal reminder for the saved contact and reveals a combo credential only on demand', async () => {
    const fixture = {
      counts: { all: 1, active: 1, dueSoon: 0, pending: 0, expired: 0, cancelled: 0, waitingReplacement: 0, unique: 1 },
      rows: [{ id: 'subscription-test', user_id: 'customer-test', service_name: 'Combo prueba', status: 'active',
        client_label: 'Cliente Especial', profile_email: 'cliente@example.test', is_combo: true, combo_access_count: 3 }],
    };
    const access = ['Netflix', 'Disney+', 'Max'].map((name, index) => ({
      item_id: String(index + 1), status: 'active', service_name: name, access_email: 'service-' + index + '@example.test', has_password: true, has_pin: true,
    }));
    rpc.mockImplementation(async (name) => {
      const replies: Record<string, unknown> = {
        support_my_sections: defaultSections.filter((section) => section !== 'receipts'),
        support_subscription_dashboard: fixture, support_workspace: emptyWorkspace, support_subscription_access: access,
        subscription_recent_approvals: { 'subscription-test': { kind: 'renewed', at: new Date().toISOString() } },
        support_subscription_reminder: { is_combo: true, is_reseller: true, owner_name: 'Cliente Especial', owner_email: 'cliente@example.test',
          owner_phone: '+584122222222', client_phone: '+584121111111', next_renewal: null, status: 'active', service_name: 'Combo prueba',
          access: access.map((item) => ({ ...item, credential_email: item.access_email })), templates: { renewal_reminder: 'Hola {{cliente}} {{cuentas}} {{enlace}}' } },
        support_reveal_subscription_access: [{ access_password: 'Clave de prueba', access_pin: '1234' }],
      };
      return { data: replies[name], error: null };
    });
    const links: URL[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { links.push(new URL(this.href)); });
    try {
      renderSupport('/admin-access/subscriptions');
      fireEvent.click(await screen.findByRole('button', { name: /Cliente Especial/ }));
      expect(await screen.findAllByText('✅ Renovado')).not.toHaveLength(0);
      expect(rpc).toHaveBeenCalledWith('subscription_recent_approvals', { p_subscription_ids: ['subscription-test'] });
      expect(screen.queryByRole('button', { name: 'Ver comprobante' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Eliminar' })).not.toBeInTheDocument();
      fireEvent.click(screen.getAllByRole('button', { name: 'Avisar' })[0]);
      await waitFor(() => expect(links).toHaveLength(1));
      expect(links[0].searchParams.get('phone')).toBe('584122222222');
      expect(links[0].searchParams.get('text')).toContain('Max: service-2@example.test');
      expect(links[0].searchParams.get('text')).toContain('vortexstreaming.online/reseller');
      expect(rpc).not.toHaveBeenCalledWith('support_reveal_subscription_access', expect.anything());
      fireEvent.click(screen.getAllByRole('button', { name: 'Ver accesos de Combo prueba' })[0]);
      const dialog = within(screen.getByRole('dialog', { name: 'Combo prueba' }));
      fireEvent.change(await dialog.findByLabelText('Servicio del combo'), { target: { value: '3' } });
      fireEvent.click(dialog.getByRole('button', { name: 'Mostrar credenciales guardadas' }));
      expect(await dialog.findByText('Clave de prueba')).toBeInTheDocument();
      expect(rpc).toHaveBeenCalledWith('support_reveal_subscription_access', { p_subscription_id: 'subscription-test', p_item_id: '3' });
      fireEvent.click(dialog.getByRole('button', { name: 'Ocultar credenciales' }));
      expect(dialog.queryByText('Clave de prueba')).not.toBeInTheDocument();
    } finally { click.mockRestore(); }
  });

  it('previews the receipt from the project storage and retains the approval action', async () => {
    const proof = { id: 'receipt-test', user_id: 'customer-test', receipt_url: 'customer-test/proof.png',
      status: 'pending_approval', created_at: '2026-12-06T14:00:00Z', method: 'Pago Móvil', amount: 1200, notes: '{"payment_currency":"VES"}' };
    const query = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: [proof], error: null }),
    };
    from.mockReturnValue(query);
    createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://example.test/storage/v1/object/sign/receipts/customer-test/proof.png?token=fixture' }, error: null });
    const rendered = renderSupport('/admin-access/receipts');

    expect(await screen.findByText('Pago Móvil')).toBeInTheDocument();
    expect(screen.getByText(/1\.200,00 VES|1200,00 VES/)).toBeInTheDocument();
    await waitFor(() => expect(rendered.container.querySelector('.support-receipt-thumbnail img')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar pago' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Pago' })).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('support_operate', { p_action: 'approve_receipt', p_id: 'receipt-test', p_detail: {} }));
  });
});
