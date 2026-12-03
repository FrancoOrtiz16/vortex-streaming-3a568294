import { fetchRegionalBinanceTransfers } from './binanceRegion.ts';

Deno.test('routes US and HTTP 451 requests once through the regional relay in the same project', async () => {
  const values = {
    SB_REGION: 'us-east-1',
    SUPABASE_URL: 'https://project.supabase.co',
    BINANCE_PAY_REGION_RELAY_SECRET: 'test-secret-with-at-least-32-characters',
  };
  const old = Object.entries(values).map(([key]) => [key, Deno.env.get(key)] as const);
  const originalFetch = globalThis.fetch;
  try {
    for (const [key, value] of Object.entries(values)) Deno.env.set(key, value);
    for (const [region, expectedCalls] of [['us-east-1', 1], ['eu-west-1', 2]] as const) {
      Deno.env.set('SB_REGION', region);
      let calls = 0;
      globalThis.fetch = (input, init) => {
        calls++;
        if (String(input).startsWith('https://api.binance.com/')) {
          if (region.startsWith('us-')) throw new Error('Sent a restricted direct request');
          return Promise.resolve(new Response(null, { status: 451 }));
        }
        const headers = new Headers(init?.headers);
        if (String(input) !== `${values.SUPABASE_URL}/functions/v1/binance-pay-history`
            || headers.get('x-region') !== 'sa-east-1' || headers.has('X-MBX-APIKEY')
            || headers.get('Authorization') !== `Bearer ${values.BINANCE_PAY_REGION_RELAY_SECRET}`) {
          throw new Error('Unexpected regional relay request');
        }
        return Promise.resolve(Response.json([]));
      };
      await fetchRegionalBinanceTransfers(
        { apiKey: 'key', secret: 'secret', payId: '12345', receiverId: '12345' }, 1000, 2000,
      );
      if (calls !== expectedCalls) throw new Error('Unexpected number of requests');
    }
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of old) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
