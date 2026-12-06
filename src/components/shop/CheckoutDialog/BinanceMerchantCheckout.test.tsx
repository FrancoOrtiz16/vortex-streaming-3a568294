import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BinanceMerchantCheckout } from './BinanceMerchantCheckout';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));

const id = '00000000-0000-0000-0000-000000000030';
const storageKey = 'vortex:binance-checkout:buyer';

function showCheckout(eligible: boolean) {
  const onDelivered = vi.fn();
  const onLockChange = vi.fn();
  render(<BinanceMerchantCheckout userId="buyer" total={0.01} items={[]} eligible={eligible}
    onDelivered={onDelivered} onLockChange={onLockChange} />);
  return { onDelivered, onLockChange };
}

function transferDetails(paymentId: string) {
  return {
    paymentId, status: 'pending', channel: 'transfer', receiver: '123456789',
    amount: '0.01', expiresAt: new Date(Date.now() + 300000).toISOString(),
  };
}

describe('BinanceMerchantCheckout', () => {
  beforeEach(() => {
    localStorage.clear();
    invoke.mockReset();
  });

  it('prepares the transfer as soon as the Binance step opens, then starts verification', async () => {
    let finishCreate!: (result: unknown) => void;
    invoke
      .mockImplementationOnce(() => new Promise((resolve) => { finishCreate = resolve; }))
      .mockResolvedValue({ data: { status: 'pending' }, error: null });

    showCheckout(true);

    await screen.findByText('Preparando los datos del pago…');
    expect(screen.queryByRole('button', { name: 'Consultar pago' })).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
    const [endpoint, request] = invoke.mock.calls[0];
    expect(endpoint).toBe('binance-pay-create');
    expect(request.body).toMatchObject({ channel: 'transfer', total: 0.01 });

    const { receiver, amount, expiresAt, ...order } = transferDetails(request.body.requestId);
    finishCreate({ data: { ...order, readOnly: { receiver, amount, expiresAt, referenceRequired: false } }, error: null });

    await screen.findByText('123456789');
    expect(screen.getByText('Pay ID del destinatario')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copiar Pay ID' })).toBeVisible();
    expect(screen.getByText('0.01 USDT')).toBeVisible();
    expect(screen.getByRole('link', { name: /Abrir Binance Pay/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Consultar pago' })).toBeVisible();
    await waitFor(() => expect(invoke).toHaveBeenCalledWith(
      'binance-pay-verify', {
        body: { paymentId: request.body.requestId, retryDelivery: false }, signal: expect.any(AbortSignal),
      },
    ));
  });

  it('shows the server discount alongside the exact payable amount', async () => {
    invoke.mockImplementationOnce((_endpoint, request) => Promise.resolve({
      data: {
        ...transferDetails(request.body.requestId),
        readOnly: {
          receiver: '123456789', amount: 8.76, expiresAt: new Date(Date.now() + 300000).toISOString(),
          discountPercentage: 12.5, discountAmount: 1.25, discountSource: 'binance',
        },
      },
      error: null,
    })).mockResolvedValue({ data: { status: 'pending' }, error: null });

    render(<BinanceMerchantCheckout userId="buyer" total={10} items={[]} eligible
      onDelivered={vi.fn()} onLockChange={vi.fn()} />);
    expect(await screen.findByText('8.76 USDT')).toBeVisible();
    expect(screen.getByText('Descuento Binance Pay (12.5%) · −1.25 USDT')).toBeVisible();
    expect(invoke.mock.calls[0][1].body.total).toBe(10);
  });

  it('recovers complete transfer details for a saved ID without creating a second order', async () => {
    localStorage.setItem(storageKey, JSON.stringify({ id, cart: '[]' }));
    invoke
      .mockResolvedValueOnce({ data: transferDetails(id), error: null })
      .mockResolvedValue({ data: { status: 'pending' }, error: null });

    showCheckout(true);

    await screen.findByText('123456789');
    expect(invoke.mock.calls[0]).toEqual(['binance-pay-verify', { body: { paymentId: id, action: 'resume' } }]);
    expect(invoke.mock.calls.every(([endpoint]) => endpoint === 'binance-pay-verify')).toBe(true);
    expect(JSON.parse(localStorage.getItem(storageKey)!)).toMatchObject({ id, payId: '123456789' });
  });

  it('reuses the saved ID if preparation was interrupted before the order existed', async () => {
    localStorage.setItem(storageKey, JSON.stringify({ id, cart: '[]', channel: 'transfer' }));
    invoke
      .mockResolvedValueOnce({ data: null, error: { context: { status: 404 } } })
      .mockResolvedValueOnce({ data: transferDetails(id), error: null })
      .mockResolvedValue({ data: { status: 'pending' }, error: null });

    showCheckout(true);

    await screen.findByText('123456789');
    expect(invoke.mock.calls[1]).toEqual([
      'binance-pay-create', { body: { requestId: id, channel: 'transfer', total: 0.01, lines: [] } },
    ]);
  });

  it('shows the server error and a retry when payment preparation fails', async () => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: { context: { status: 503, json: async () => ({
        code: 'configuration_unavailable', error: 'Binance Pay por Pay ID no está disponible.',
      }) } },
    });
    showCheckout(true);

    await screen.findByText('Binance Pay por Pay ID no está disponible.');
    expect(localStorage.getItem(storageKey)).toBeNull();
    expect(screen.getByRole('button', { name: 'Iniciar pago' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Consultar pago' })).toBeNull();
  });

  it('prioritizes cancellation over a running poll and clears the order only after server confirmation', async () => {
    localStorage.setItem(storageKey, JSON.stringify({
      ...transferDetails(id), id, payId: '123456789', cart: '[]',
    }));
    let finishPoll!: (result: unknown) => void;
    let finishCancel!: (result: unknown) => void;
    invoke
      .mockImplementationOnce(() => new Promise((resolve) => { finishPoll = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishCancel = resolve; }));
    const onCancelled = vi.fn();
    render(<BinanceMerchantCheckout userId="buyer" total={0.01} items={[]} eligible
      onDelivered={vi.fn()} onLockChange={vi.fn()} onCancelled={onCancelled} />);

    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar orden' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(screen.getByRole('button', { name: 'Cancelando…' })).toBeDisabled();
    expect(invoke.mock.calls[0][1].signal.aborted).toBe(true);
    expect(invoke.mock.calls[1]).toEqual([
      'binance-pay-verify', { body: { paymentId: id, retryDelivery: true, action: 'cancel' } },
    ]);
    expect(onCancelled).not.toHaveBeenCalled();
    expect(localStorage.getItem(storageKey)).not.toBeNull();

    finishCancel({ data: { status: 'cancelled' }, error: null });
    await waitFor(() => expect(onCancelled).toHaveBeenCalledWith(true));
    expect(localStorage.getItem(storageKey)).toBeNull();

    finishPoll({ data: { status: 'pending' }, error: null });
    expect(await screen.findByText('Orden cancelada.')).toBeVisible();
  });

  it('keeps the active order when Binance finds a transfer during cancellation', async () => {
    localStorage.setItem(storageKey, JSON.stringify({
      ...transferDetails(id), id, payId: '123456789', cart: '[]',
    }));
    invoke
      .mockResolvedValueOnce({ data: { status: 'pending' }, error: null })
      .mockResolvedValueOnce({ data: { status: 'pending', verificationIssue: 'payment_detected' }, error: null });
    const onCancelled = vi.fn();
    render(<BinanceMerchantCheckout userId="buyer" total={0.01} items={[]} eligible
      onDelivered={vi.fn()} onLockChange={vi.fn()} onCancelled={onCancelled} />);

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar orden' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    expect(await screen.findByText('Ya existe un pago registrado. Consulta el estado del pago.')).toBeVisible();
    expect(onCancelled).not.toHaveBeenCalled();
    expect(localStorage.getItem(storageKey)).not.toBeNull();
  });

  it('resumes a confirmed payment and retries delivery using the same payment ID', async () => {
    localStorage.setItem(storageKey, JSON.stringify({ id, cart: '[]' }));
    invoke
      .mockResolvedValueOnce({ data: { status: 'paid', delivery: 'pending' }, error: null })
      .mockResolvedValueOnce({ data: { status: 'paid', delivery: 'delivered' }, error: null });
    const { onDelivered, onLockChange } = showCheckout(false);

    await screen.findByText('Pago confirmado · entrega pendiente');
    expect(onLockChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar entrega' }));

    await waitFor(() => expect(onDelivered).toHaveBeenCalledWith(true));
    expect(invoke.mock.calls).toEqual([
      ['binance-pay-verify', { body: { paymentId: id, action: 'resume' } }],
      ['binance-pay-verify', { body: { paymentId: id, retryDelivery: true } }],
    ]);
    expect(localStorage.getItem(storageKey)).toBeNull();
  });

  it('clears the resumed checkout when Binance has paid for manual credentials', async () => {
    localStorage.setItem(storageKey, JSON.stringify({ id, cart: '[]', channel: 'transfer' }));
    invoke.mockResolvedValueOnce({ data: { status: 'paid', delivery: 'awaiting_credentials' }, error: null });
    const onAwaitingCredentials = vi.fn();
    const onDelivered = vi.fn();
    render(<BinanceMerchantCheckout userId="buyer" total={10} items={[]} eligible={false}
      onDelivered={onDelivered} onAwaitingCredentials={onAwaitingCredentials} onLockChange={vi.fn()} />);

    await waitFor(() => expect(onAwaitingCredentials).toHaveBeenCalledWith(true));
    expect(onDelivered).not.toHaveBeenCalled();
    expect(localStorage.getItem(storageKey)).toBeNull();
    expect(invoke).toHaveBeenCalledExactlyOnceWith('binance-pay-verify', { body: { paymentId: id, action: 'resume' } });
  });

  it('keeps checking a transfer sent at the last second for 10 minutes after the window', async () => {
    const saved = { id, cart: '[]', channel: 'transfer', payId: '123456789', amount: '0.01' };
    localStorage.setItem(storageKey, JSON.stringify({ ...saved, expiresAt: new Date(Date.now() - 60000).toISOString() }));
    invoke.mockResolvedValue({ data: { status: 'pending' }, error: null });

    showCheckout(true);

    await waitFor(() => expect(invoke).toHaveBeenCalledWith('binance-pay-verify', {
      body: { paymentId: id, retryDelivery: false }, signal: expect.any(AbortSignal),
    }));
  });

  it('stops automatic checks once the 10-minute grace period has passed', async () => {
    const saved = { id, cart: '[]', channel: 'transfer', payId: '123456789', amount: '0.01' };
    localStorage.setItem(storageKey, JSON.stringify({ ...saved, expiresAt: new Date(Date.now() - 11 * 60000).toISOString() }));
    invoke.mockResolvedValue({ data: { status: 'pending' }, error: null });

    showCheckout(true);

    await screen.findByText('La verificación automática terminó. Si ya pagaste, usa «Consultar pago».');
    expect(invoke).not.toHaveBeenCalled();
  });
  it('«Consultar pago» searches the wider Binance history and asks for the order ID on duplicates', async () => {
    const saved = { id, cart: '[]', channel: 'transfer', payId: '123456789', amount: '1.01' };
    localStorage.setItem(storageKey, JSON.stringify({ ...saved, expiresAt: new Date(Date.now() - 11 * 60000).toISOString() }));
    invoke.mockResolvedValue({ data: { status: 'pending', verificationIssue: 'reference_required', transferState: 'ambiguous' }, error: null });

    showCheckout(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Consultar pago' }));

    await waitFor(() => expect(invoke).toHaveBeenCalledWith('binance-pay-verify', {
      body: { paymentId: id, retryDelivery: true, extended: true },
    }));
    const input = await screen.findByLabelText('ID de Orden (Binance)');
    fireEvent.change(input, { target: { value: '469186915531317248' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verificar ID' }));
    await waitFor(() => expect(invoke).toHaveBeenLastCalledWith('binance-pay-verify', {
      body: { paymentId: id, retryDelivery: true, reference: '469186915531317248', extended: true },
    }));
  });
});
