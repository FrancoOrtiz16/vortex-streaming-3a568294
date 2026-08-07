import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { queryBinanceOrder, mapBinanceStatus } from '../_shared/binancePay.ts';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/**
 * Webhook público de Binance Pay.
 * No confiamos en el cuerpo recibido: solo tomamos el merchantTradeNo y
 * volvemos a consultar el estado directamente contra la API de Binance
 * firmando con las credenciales del comercio.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const raw = await req.text();
    let outer: any = {};
    try {
      outer = JSON.parse(raw || '{}');
    } catch {
      return json({ returnCode: 'FAIL', returnMessage: 'Payload inválido' }, 400);
    }

    let inner: any = {};
    if (typeof outer?.data === 'string') {
      try { inner = JSON.parse(outer.data); } catch { inner = {}; }
    } else if (outer?.data && typeof outer.data === 'object') {
      inner = outer.data;
    }

    const merchantTradeNo: string | undefined =
      inner?.merchantTradeNo ?? outer?.merchantTradeNo ?? inner?.merchant_trade_no;

    if (!merchantTradeNo || typeof merchantTradeNo !== 'string') {
      return json({ returnCode: 'FAIL', returnMessage: 'merchantTradeNo ausente' }, 400);
    }

    const adminClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const { data: payment } = await adminClient
      .from('binance_payments')
      .select('id, status, subscription_ids, merchant_trade_no')
      .eq('merchant_trade_no', merchantTradeNo)
      .maybeSingle();

    if (!payment) {
      console.warn('[binance-pay-webhook] Pago desconocido:', merchantTradeNo);
      return json({ returnCode: 'SUCCESS', returnMessage: null });
    }

    const remote = await queryBinanceOrder(merchantTradeNo);
    const mapped = mapBinanceStatus(remote?.status ?? '');

    if (mapped !== payment.status) {
      const update: Record<string, unknown> = { status: mapped, raw: remote as unknown };
      if (mapped === 'paid') update.paid_at = new Date().toISOString();
      await adminClient.from('binance_payments').update(update).eq('id', payment.id);

      // Entrega manual: solo se anota la verificación en el historial.
      if (mapped === 'paid' && Array.isArray(payment.subscription_ids) && payment.subscription_ids.length > 0) {
        await adminClient
          .from('payment_history')
          .update({
            method: 'Binance Pay',
            notes: JSON.stringify({
              binance_verified: true,
              merchant_trade_no: merchantTradeNo,
              transaction_id: remote?.transactionId ?? null,
              verified_at: new Date().toISOString(),
            }),
          })
          .in('subscription_id', payment.subscription_ids);
      }
    }

    return json({ returnCode: 'SUCCESS', returnMessage: null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error desconocido';
    console.error('[binance-pay-webhook]', message);
    return json({ returnCode: 'FAIL', returnMessage: message }, 500);
  }
});