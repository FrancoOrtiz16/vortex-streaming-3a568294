import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { binancePayRequest } from '../_shared/binancePay.ts';

interface CreateBody {
  description?: string;
  subscriptionIds?: string[];
  returnUrl?: string;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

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

    let body: CreateBody;
    try {
      body = await req.json();
    } catch {
      return json({ error: 'Cuerpo de solicitud inválido' }, 400);
    }

    const requestedSubscriptionIds = Array.isArray(body?.subscriptionIds)
      ? body.subscriptionIds.filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 50)
      : [];

    if (requestedSubscriptionIds.length === 0) {
      return json({ error: 'Debes indicar las suscripciones a pagar' }, 400);
    }

    // Solo se aceptan suscripciones que realmente pertenecen a quien paga:
    // así nadie puede colgar el pago propio del historial de otro cliente.
    const { data: ownedSubs, error: ownedError } = await adminClient
      .from('subscriptions')
      .select('id, custom_price, reseller_sale_price, services:service_id ( price )')
      .eq('user_id', user.id)
      .in('id', requestedSubscriptionIds);
    if (ownedError) {
      console.error('[binance-pay-create] No se pudieron verificar las suscripciones:', ownedError.message);
      return json({ error: 'No se pudieron verificar las suscripciones del pedido' }, 500);
    }
    const subscriptionIds = (ownedSubs ?? []).map((s: { id: string }) => s.id);
    if (subscriptionIds.length !== requestedSubscriptionIds.length) {
      return json({ error: 'Alguna de las suscripciones del pedido no te pertenece' }, 403);
    }

    // El monto NUNCA viene del cliente: se recalcula acá desde el precio
    // guardado de cada suscripción (o, en su defecto, el del catálogo).
    type SubRow = {
      custom_price: number | null;
      reseller_sale_price: number | null;
      services: { price: number | null } | { price: number | null }[] | null;
    };
    const catalogPrice = (row: SubRow) => {
      const svc = Array.isArray(row.services) ? row.services[0] : row.services;
      return Number(svc?.price ?? 0);
    };
    const amount = (ownedSubs ?? []).reduce((total: number, row: SubRow) => {
      const price = Number(row.reseller_sale_price ?? row.custom_price ?? catalogPrice(row));
      return total + (Number.isFinite(price) && price > 0 ? price : 0);
    }, 0);

    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
      console.error('[binance-pay-create] Monto calculado inválido para el usuario', user.id);
      return json({ error: 'No se pudo calcular el monto del pedido' }, 400);
    }

    const description = String(body?.description ?? 'Vortex Streaming').slice(0, 120);
    const merchantTradeNo = `VTX${Date.now()}${Math.floor(Math.random() * 1000)}`;

    const orderData = await binancePayRequest<{
      prepayId: string;
      checkoutUrl: string;
      qrcodeLink?: string;
      universalUrl?: string;
      deeplink?: string;
    }>('/binancepay/openapi/v3/order', {
      env: { terminalType: 'WEB' },
      merchantTradeNo,
      orderAmount: Number(amount.toFixed(2)),
      currency: 'USDT',
      description,
      goodsDetails: [
        {
          goodsType: '02',
          goodsCategory: 'Z000',
          referenceGoodsId: merchantTradeNo,
          goodsName: description.slice(0, 60),
        },
      ],
      returnUrl: typeof body?.returnUrl === 'string' ? body.returnUrl.slice(0, 300) : undefined,
    });

    const { data: inserted, error: insertError } = await adminClient
      .from('binance_payments')
      .insert({
        user_id: user.id,
        merchant_trade_no: merchantTradeNo,
        prepay_id: orderData.prepayId,
        checkout_url: orderData.checkoutUrl,
        qr_content: orderData.qrcodeLink ?? null,
        amount,
        currency: 'USDT',
        status: 'pending',
        subscription_ids: subscriptionIds,
        description,
      })
      .select('id, merchant_trade_no, checkout_url, qr_content, status')
      .single();

    if (insertError) {
      console.error('[binance-pay-create] No se pudo guardar el pago:', insertError.message);
      return json({ error: 'No se pudo registrar el pago' }, 500);
    }

    return json({
      paymentId: inserted.id,
      merchantTradeNo: inserted.merchant_trade_no,
      checkoutUrl: inserted.checkout_url,
      qrContent: inserted.qr_content,
      universalUrl: orderData.universalUrl ?? null,
      deeplink: orderData.deeplink ?? null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error desconocido';
    console.error('[binance-pay-create]', message);
    return json({ error: 'No se pudo iniciar el pago. Intenta de nuevo.' }, 500);
  }
});