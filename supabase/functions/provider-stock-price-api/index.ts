import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';

const MAX_BODY_BYTES = 128 * 1024;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

async function readJson(req: Request): Promise<unknown> {
  if (!req.body) throw new SyntaxError('missing body');

  const reader = req.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) throw new RangeError('body too large');
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'method_not_allowed' }, { status: 405, headers: { Allow: 'POST' } });
  }

  const key = req.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/i)?.[1];
  if (!key) return Response.json({ error: 'invalid_key' }, { status: 401 });

  const contentType = req.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    return Response.json({ error: 'expected_json' }, { status: 415 });
  }

  if (Number(req.headers.get('content-length')) > MAX_BODY_BYTES) {
    return Response.json({ error: 'body_too_large' }, { status: 413 });
  }

  let payload: unknown;
  try {
    payload = await readJson(req);
  } catch (error) {
    return error instanceof RangeError
      ? Response.json({ error: 'body_too_large' }, { status: 413 })
      : Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const { observedAt, products } = (payload ?? {}) as { observedAt?: unknown; products?: unknown };
  if (typeof observedAt !== 'string' || !ISO_TIMESTAMP.test(observedAt) || !Number.isFinite(Date.parse(observedAt))
    || !Array.isArray(products) || products.length < 1 || products.length > 200) {
    return Response.json({ error: 'invalid_update' }, { status: 400 });
  }

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return Response.json({ error: 'integration_unavailable' }, { status: 503 });

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data, error } = await supabase.rpc('ingest_provider_stock_prices', {
    p_key_hash: hash,
    p_observed_at: new Date(observedAt).toISOString(),
    p_products: products,
  });

  if (error?.code === '42501') return Response.json({ error: 'invalid_key' }, { status: 401 });
  if (error?.code === '22023') return Response.json({ error: 'invalid_update', message: error.message }, { status: 400 });
  if (error) {
    console.error('Provider stock update failed', error.code);
    return Response.json({ error: 'integration_unavailable' }, { status: 503 });
  }

  return Response.json(data);
});
