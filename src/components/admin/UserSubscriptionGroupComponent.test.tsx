import { RECENT_APPROVAL_MS, type RecentApproval } from '@/lib/recentApproval';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserSubscriptionGroupComponent, type UserGroup } from './UserSubscriptionGroupComponent';
import { CLIENT_PHONE_OWNER_EMAIL } from '@/lib/messagingPhone';
import type { ServiceRowData } from '@/types/serviceRowData';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
  },
}));
vi.mock('@/lib/userRoles', () => ({ isUserReseller: async () => false }));

function subscription(id: string, service: string, profileName: string | null): ServiceRowData {
  return {
    id, user_id: 'owner', service_name: service, profile_name: profileName,
    status: 'active', next_renewal: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    last_renewal: null, credential_email: null, credential_password: null, profile_pin: null,
    client_label: 'Titular de la cuenta', client_phone: '+584241234567', phone: '+584121111111',
  };
}

function renderGroup(email: string, subscriptions: ServiceRowData[], onReviewComboMargin?: (sub: ServiceRowData) => void, recentApprovalBySubId?: Record<string, RecentApproval>) {
  const group: UserGroup = {
    user_id: 'owner', display_name: 'Titular de la cuenta', email, subscriptions, initials: 'TC',
    activeSubscriptionCount: subscriptions.length, anyExpiringSoon: true, pendingCount: 0, soonestDays: 2,
  };

  const openAccess = vi.fn();
  render(<UserSubscriptionGroupComponent
    group={group}
    isOpen
    onToggleExpand={vi.fn()}
    formatDate={() => 'Fecha de vencimiento'}
    openReceiptModal={vi.fn()}
    onEditSubscription={openAccess}
    onDeleteSubscription={vi.fn()}
    onApprovePayment={vi.fn()}
    onTransferSubscription={vi.fn()}
    onReviewComboMargin={onReviewComboMargin}
    recentApprovalBySubId={recentApprovalBySubId}
    isAdmin
  />);
  return openAccess;
}

function captureWhatsApp() {
  const sent: URL[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    sent.push(new URL(this.href));
  });
  return sent;
}

function clickReminder(service: string) {
  const row = screen.getByRole('row', { name: new RegExp(service) });
  fireEvent.click(within(row).getByRole('button', { name: 'Avisar' }));
}

afterEach(() => vi.restoreAllMocks());
beforeEach(() => rpc.mockReset().mockResolvedValue({ data: [], error: null }));

describe('WhatsApp renewal reminders', () => {
  it('uses the saved emails of a combo and keeps passwords out of the reminder', async () => {
    const sent = captureWhatsApp();
    const combo = { ...subscription('combo', 'Netflix y Disney+', 'Ana'), is_combo: true, combo_access_count: 2 };
    const openAccess = renderGroup(CLIENT_PHONE_OWNER_EMAIL, [combo]);
    rpc.mockResolvedValueOnce({
      data: [
        { id: 'netflix', service_name: 'Netflix', credential_email: 'netflix@example.test', credential_password: 'password-a' },
        { id: 'disney', service_name: 'Disney+', credential_email: 'disney@example.test', credential_password: 'password-b' },
      ], error: null,
    });

    const row = within(screen.getByRole('row', { name: /Netflix y Disney/ }));
    expect(row.queryByText('No disponible')).not.toBeInTheDocument();
    fireEvent.click(row.getByRole('button', { name: 'Ver accesos de Netflix y Disney+' }));
    expect(openAccess).toHaveBeenCalledWith(combo);
    clickReminder('Netflix y Disney');

    await waitFor(() => expect(sent).toHaveLength(1));
    const message = sent[0].searchParams.get('text');
    expect(message).toContain('Hola Ana,');
    expect(message).toContain('Netflix: netflix@example.test');
    expect(message).toContain('Disney+: disney@example.test');
    expect(message).not.toContain('password-');
    expect(rpc).toHaveBeenCalledWith('get_combo_items_credentials_batch', { _subscription_ids: ['combo'] });
    expect(rpc).not.toHaveBeenCalledWith('get_subscription_credentials', expect.anything());
  });

  it('supports the legacy combo RPC without using the parent credential', async () => {
    const sent = captureWhatsApp();
    renderGroup('owner@example.test', [{ ...subscription('combo', 'Combo anterior', null), is_combo: true }]);
    rpc
      .mockResolvedValueOnce({ data: [{ id: 'part', credential_email: 'access@example.test' }], error: null })
      .mockResolvedValueOnce({ data: [{ id: 'part', service_name: 'Max', credential_email: 'access@example.test' }], error: null });
    clickReminder('Combo anterior');
    await waitFor(() => expect(sent[0]?.searchParams.get('text')).toContain('Max: access@example.test'));
    expect(rpc).toHaveBeenLastCalledWith('get_combo_items_credentials', { _subscription_id: 'combo' });
  });

  it('uses the saved name of the selected subscription under the shared account', async () => {
    const sent = captureWhatsApp();
    renderGroup(' ' + CLIENT_PHONE_OWNER_EMAIL.toUpperCase() + ' ', [
      subscription('one', 'Netflix', '  Zuly  '),
      subscription('two', 'Prime Video', 'Ana María'),
    ]);

    clickReminder('Netflix');
    await waitFor(() => expect(sent[0]?.searchParams.get('text')).toContain('Hola Zuly,'));
    expect(sent[0]?.searchParams.get('phone')).toBe('584241234567');

    clickReminder('Prime Video');
    await waitFor(() => expect(sent[1]?.searchParams.get('text')).toContain('Hola Ana María,'));
  });

  it('uses a neutral greeting for the shared account when the subscription has no name', async () => {
    const sent = captureWhatsApp();
    renderGroup(CLIENT_PHONE_OWNER_EMAIL, [subscription('one', 'Netflix', '  ')]);

    clickReminder('Netflix');

    await waitFor(() => expect(sent[0]?.searchParams.get('text')).toContain('Hola Cliente,'));
  });

  it('uses the regular account name for other owners', async () => {
    const sent = captureWhatsApp();
    renderGroup('otro@example.test', [subscription('one', 'Netflix', 'Zuly')]);

    clickReminder('Netflix');

    await waitFor(() => expect(sent[0]?.searchParams.get('text')).toContain('Hola Titular de la cuenta,'));
    expect(sent[0]?.searchParams.get('phone')).toBe('584121111111');
  });
});

it('displays the margin in dollars and a rounded zero without a negative sign', () => {
  renderGroup('cliente@example.test', [
    { ...subscription('one', 'Combo principal', null), profit: 2.45 },
    { ...subscription('two', 'Combo de ejemplo', null), profit: -0.00001 },
  ]);

  const mainCombo = within(screen.getByRole('row', { name: /Combo principal/ }));
  const zeroCombo = within(screen.getByRole('row', { name: /Combo de ejemplo/ }));
  expect(mainCombo.getByText('Ganancia +$2.45')).toBeInTheDocument();
  expect(zeroCombo.getByText('Ganancia $0.00')).toBeInTheDocument();
});

it('lets admins review a triple combo with incomplete costs', () => {
  const combo = { ...subscription('triple', 'Netflix & Disney+ & Max', null), is_combo: true, profit: null };
  const review = vi.fn();
  renderGroup('cliente@example.test', [combo], review);

  const row = within(screen.getByRole('row', { name: /Netflix & Disney\+ & Max/ }));
  expect(row.getByText('Ganancia pendiente')).toBeInTheDocument();
  fireEvent.click(row.getByRole('button', { name: 'Revisar costos' }));
  expect(review).toHaveBeenCalledWith(combo);
});


it('removes the approval stamp after 24 hours while the dashboard stays open', () => {
  vi.useFakeTimers();
  try {
    const now = new Date('2026-12-11T12:00:00Z');
    vi.setSystemTime(now);
    renderGroup('cliente@example.test', [subscription('renewal', 'Netflix', null)], undefined, {
      renewal: { kind: 'renewed', at: new Date(now.getTime() - RECENT_APPROVAL_MS + 2_000).toISOString() },
    });
    expect(screen.getAllByText('✅ Renovado').length).toBeGreaterThan(0);
    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.queryByText('✅ Renovado')).not.toBeInTheDocument();
  } finally { vi.useRealTimers(); }
});
