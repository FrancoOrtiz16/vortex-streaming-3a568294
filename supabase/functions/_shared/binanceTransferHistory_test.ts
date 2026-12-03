import { fetchBinanceTransfers } from './binanceTransferHistory.ts';

const config = { apiKey: 'fixture-key', secret: 'fixture-secret', payId: '12345678', receiverId: '87654321' };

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
