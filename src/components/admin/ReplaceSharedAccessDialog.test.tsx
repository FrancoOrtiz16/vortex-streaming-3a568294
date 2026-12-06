import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReplaceSharedAccessDialog } from './ReplaceSharedAccessDialog';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));

it('replaces a shared combo access only after confirming a different email', async () => {
  rpc.mockResolvedValue({ data: 2, error: null });
  const onReplaced = vi.fn();
  render(<ReplaceSharedAccessDialog subscriptionId="subscription" comboItemId="combo-item"
    service="Prime Video Perfil" currentEmail="old@example.com" onReplaced={onReplaced} />);

  fireEvent.click(screen.getByRole('button', { name: 'Reemplazar acceso por caída' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Reemplazar acceso por caída' }));
  const email = dialog.getByLabelText('Correo nuevo');
  const confirm = dialog.getByRole('button', { name: 'Confirmar reemplazo' });

  fireEvent.change(email, { target: { value: 'OLD@example.com' } });
  fireEvent.click(confirm);
  expect(dialog.getByRole('alert')).toHaveTextContent('Escribe un correo distinto al actual');
  expect(rpc).not.toHaveBeenCalled();

  fireEvent.change(email, { target: { value: 'new@example.com' } });
  fireEvent.click(confirm);
  await waitFor(() => expect(onReplaced).toHaveBeenCalledOnce());
  expect(rpc).toHaveBeenCalledExactlyOnceWith('admin_replace_shared_subscription_access', {
    p_subscription_id: 'subscription', p_combo_item_id: 'combo-item',
    p_expected_email: 'old@example.com', p_new_email: 'new@example.com', p_new_password: null,
  });
});
