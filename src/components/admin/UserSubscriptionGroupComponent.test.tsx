import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserSubscriptionGroupComponent, type UserGroup } from './UserSubscriptionGroupComponent';
import { CLIENT_PHONE_OWNER_EMAIL } from '@/lib/messagingPhone';
import type { ServiceRowData } from '@/types/serviceRowData';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: async () => ({ data: [], error: null }),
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

function renderGroup(email: string, subscriptions: ServiceRowData[]) {
  const group: UserGroup = {
    user_id: 'owner', display_name: 'Titular de la cuenta', email, subscriptions, initials: 'TC',
    activeSubscriptionCount: subscriptions.length, anyExpiringSoon: true, pendingCount: 0, soonestDays: 2,
  };

  render(<UserSubscriptionGroupComponent
    group={group}
    isOpen
    onToggleExpand={vi.fn()}
    formatDate={() => 'Fecha de vencimiento'}
    openReceiptModal={vi.fn()}
    onEditSubscription={vi.fn()}
    onDeleteSubscription={vi.fn()}
    onApprovePayment={vi.fn()}
    onTransferSubscription={vi.fn()}
    isAdmin
  />);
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

describe('WhatsApp renewal reminders', () => {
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
