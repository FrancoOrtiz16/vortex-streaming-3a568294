import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor, isAllowedOrigin } from '../_shared/cors.ts';
import { readOnlyCheckoutDetails } from '../_shared/binanceCheckoutDetails.ts';
import { getReadOnlyReceiver, getTransferConfig } from '../_shared/binanceTransferHistory.ts';

interface CreateBody {
  action?: 'availability';
  requestId?: string;
  channel?: 'merchant' | 'transfer';
  lines?: unknown[];
  total?: number;
}

Deno.serve(async (req) => {
  const headers = corsHeadersFor(req);
  const json = (body: unknown, status = 200) =>
    Response.json(body, { status, headers });
  const origin = req.headers.get('Origin');
  if (origin && !isAllowedOrigin(origin)) return json({ error: 'Origen no permitido' }, 403);
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'No autenticado' }, 401);

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData?.user) return json({ error: 'Sesión inválida' }, 401);
    const user = userData.user;

    const adminClient = createClient(supabaseUrl, serviceKey);

    let body: CreateBody;
    try {
      body = await req.json();
    } catch {
      return json({ error: 'Cuerpo de solicitud inválido' }, 400);
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json({ error: 'Cuerpo de solicitud inválido' }, 400);
    }

    const receiver = getReadOnlyReceiver();
    const config = getTransferConfig(receiver);
    const availability = body.action === 'availability' || (body.channel === 'transfer' && !body.requestId);
    if (!receiver || !config) {
      console.warn('[binance-pay-create:configuration]', receiver
        ? 'read_only_credentials_or_binance_id_invalid' : 'receiver_missing_or_invalid');
      const code = 'configuration_unavailable';
      return availability
        ? json({ available: false, readOnly: Boolean(receiver), code })
        : json({ code, error: 'Binance Pay por Pay ID no está disponible en este momento.' }, 503);
    }
    if (availability) {
      const { error } = await adminClient.from('binance_payments').select('read_only_reference_required').limit(1);
      if (error) console.error('[binance-pay-create:availability]', error.code);
      return json({ available: !error, readOnly: true, ...(error ? { code: 'checkout_unavailable' } : {}) });
    }
    // Límite básico: máximo 5 intentos de creación de orden por minuto por
    // usuario, antes de gastar una llamada saliente contra la API de Binance.
    const { data: allowed, error: rateLimitError } = await adminClient.rpc('check_and_increment_rate_limit', {
      _key: `binance-pay-create:${user.id}`,
      _max_count: 5,
      _window_seconds: 60,
    });
    if (rateLimitError) {
      console.error('[binance-pay-create] rate limit check error:', rateLimitError.message);
    } else if (allowed === false) {
      return json({ error: 'Demasiados intentos. Espera un momento antes de volver a intentarlo.' }, 429);
    }

    if (!body.requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.requestId)
      || !Array.isArray(body.lines) || typeof body.total !== 'number' || !Number.isFinite(body.total)) {
      return json({ error: 'Carrito inválido' }, 400);
    }
    const { data: prepared, error } = await adminClient.rpc('reserve_read_only_binance_checkout', {
      p_id: body.requestId, p_lines: body.lines, p_total: body.total, p_pay_id: receiver, p_buyer: user.id,
    });
    if (error) return json({ error: error.message.replace(' o envía un comprobante', '') }, 400);
    const payment = Array.isArray(prepared) ? prepared[0] : prepared;
    const readOnly = readOnlyCheckoutDetails(payment);
    return json({ paymentId: payment.id, channel: 'transfer', readOnly, ...readOnly, payId: readOnly.receiver });
  } catch (error) {
    console.error('[binance-pay-create]', error instanceof Error ? error.message : 'Error desconocido');
    return json({ error: 'No se pudo iniciar Binance Pay.' }, 500);
  }
});
