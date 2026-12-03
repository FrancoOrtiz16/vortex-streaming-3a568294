import { fetchBinanceTransfers, getReadOnlyReceiver, getTransferConfig } from './binanceTransferHistory.ts';

const config = { apiKey: 'fixture-key', secret: 'fixture-secret', payId: '12345678', receiverId: '87654321' };

Deno.test('reads the canonical Pay ID as an exact decimal identifier', () => {
  const name = 'BINANCE_PAY_RECEIVER_ID';
  const original = Deno.env.get(name);
  try {
    Deno.env.delete(name);
    if (getReadOnlyReceiver() !== null) throw new Error('Missing Pay ID was accepted');
    for (const value of ['1234', '123456789012345678901', '01234a', '１２３４５', '1 2345']) {
      Deno.env.set(name, value);
      if (getReadOnlyReceiver() !== null) throw new Error('Invalid Pay ID was accepted');
    }
    const valid = '00012345678901234567';
    Deno.env.set(name, `  ${valid}  `);
    if (getReadOnlyReceiver() !== valid) throw new Error('Valid Pay ID lost precision');
    Deno.env.delete(name);
    if (getTransferConfig() !== null) throw new Error('Read-only mode was configured without the canonical Pay ID');
  } finally {
    if (original === undefined) Deno.env.delete(name);
    else Deno.env.set(name, original);
  }
});

Deno.test('requires evidence of the configured recipient and rejects a conflicting Pay ID or late movement', async () => {
  const originalFetch = globalThis.fetch;
  try {
    const row = { orderType: 'C2C', transactionTime: 1700000000000, amount: '10', currency: 'USDT' };
    globalThis.fetch = () => Promise.resolve(Response.json({
      success: true, code: '000000', data: [
        { ...row, transactionId: 'without-name', receiverInfo: { binanceId: '87654321' } },
        { ...row, transactionId: 'pay-id-only', receiverInfo: { payId: '12345678' } },
        { ...row, transactionId: 'wrong-binance-id', receiverInfo: { binanceId: '87654320', payId: '12345678' } },
        { ...row, transactionId: 'wrong-pay-id', receiverInfo: { binanceId: '87654321', payId: '12345670' } },
        { ...row, transactionId: 'unknown-receiver' },
        { ...row, transactionId: 'late', transactionTime: 1700000000001, receiverInfo: { binanceId: '87654321' } },
      ],
    }));
    const result = await fetchBinanceTransfers(config, 1699999999000, 1700000000000);
    if (result.map((item: { transaction_id: string }) => item.transaction_id).join(',') !== 'without-name,pay-id-only') {
      throw new Error('The receiver or the transfer time was matched incorrectly');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test('accepts inbound USDT and preserves an 18-digit numeric Binance order ID', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = () => Promise.resolve(new Response(`{
      "success": true, "code": "000000", "data": [
        {"orderType":"C2C","transactionId":"in-1","orderId":123456789012345679,"transactionTime":1700000000000,
         "amount":"10.00000001","currency":"USDT","payerInfo":{"name":"Buyer"},"receiverInfo":{"binanceId":"87654321"}},
        {"orderType":"C2C","transactionId":"out-1","transactionTime":1700000000000,
         "amount":"10","currency":"USDT","payerInfo":{"binanceId":"12345678"},"receiverInfo":{"binanceId":"87654321"}},
        {"orderType":"C2C","transactionId":"wrong-payee","transactionTime":1700000000000,
         "amount":"10","currency":"USDT","payerInfo":{"name":"Buyer"},"receiverInfo":{"binanceId":"11111111"}}
      ]}`));
    const result = await fetchBinanceTransfers(config, 1699999999000, 1700000001000);
    if (result.length !== 1 || result[0].order_id !== '123456789012345679' || result[0].amount !== '10.00000001') {
      throw new Error('The transfer was incorrectly filtered or its precision was lost');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test('does not interpret HTTP 451 or a full history page as an empty history', async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const [response, expected] of [
      [new Response('', { status: 451 }), 'HTTP 451'],
      [Response.json({ success: true, code: '000000', data: Array(100).fill({}) }), 'Historial incompleto'],
    ] as const) {
      globalThis.fetch = () => Promise.resolve(response);
      const error = await fetchBinanceTransfers(config, 1699999999000, 1700000001000).then(
        () => null, (reason: unknown) => reason,
      );
      if (!(error instanceof Error) || !error.message.includes(expected)) throw new Error(`Expected ${expected}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
