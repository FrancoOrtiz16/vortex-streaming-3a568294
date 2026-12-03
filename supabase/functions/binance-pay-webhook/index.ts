import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { queryBinanceOrder, mapBinanceStatus, verifyBinanceWebhookSignature } from '../_shared/binancePay.ts';

const MAX_TIMESTAMP_SKEW_MS = 5 * 60 * 1000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/**
 * Webhook público de Binance Pay.
 * No confiamos en el cuerpo recibido para decidir el estado del pago: solo
 * tomamos el merchantTradeNo y volvemos a consultar el estado directamente
 * contra la API de Binance firmando con las credenciales del comercio.
 * Antes de eso, sí exigimos que la petición esté firmada por Binance para
 * que el endpoint no quede abierto a cualquiera en internet.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const timestamp = req.headers.get('BinancePay-Timestamp') ?? '';
    const nonce = req.headers.get('BinancePay-Nonce') ?? '';
    const certificateSerial = req.headers.get('BinancePay-Certificate-SN') ?? '';
    const signature = req.headers.get('BinancePay-Signature') ?? '';

    const raw = await req.text();

    if (!timestamp || !nonce || !signature || !certificateSerial) {
      console.warn('[binance-pay-webhook] Petición sin cabeceras de firma');
      return json({ returnCode: 'FAIL', returnMessage: 'Firma ausente' }, 401);
    }

    const skewMs = Math.abs(Date.now() - Number(timestamp));
    if (!Number.isFinite(skewMs) || skewMs > MAX_TIMESTAMP_SKEW_MS) {
      console.warn('[binance-pay-webhook] Timestamp fuera de rango:', timestamp);
      return json({ returnCode: 'FAIL', returnMessage: 'Timestamp inválido' }, 401);
    }

    const validSignature = await verifyBinanceWebhookSignature({ timestamp, nonce, body: raw, signature, certificateSerial });
    if (!validSignature) {
      console.warn('[binance-pay-webhook] Firma inválida');
      return json({ returnCode: 'FAIL', returnMessage: 'Firma inválida' }, 401);
    }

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

    const { data: payment, error: paymentError } = await adminClient
      .from('binance_payments')
      .select('id, status')
      .eq('merchant_trade_no', merchantTradeNo)
      .eq('payment_channel', 'merchant')
      .maybeSingle();

    if (paymentError) throw paymentError;
    if (!payment) {
      console.warn('[binance-pay-webhook] Pago desconocido:', merchantTradeNo);
      return json({ returnCode: 'SUCCESS', returnMessage: null });
    }

    if (payment.status !== 'paid') {
      const remote = await queryBinanceOrder(merchantTradeNo);
      const mapped = mapBinanceStatus(remote?.status ?? '');
      if (mapped === 'paid') {
        const { data: confirmed, error } = await adminClient.rpc('confirm_binance_payment', {
          p_payment_id: payment.id,
          p_remote: remote,
        });
        if (error) throw error;
        if (confirmed) {
          const { error: deliveryError } = await adminClient.rpc('retry_binance_delivery', { p_payment_id: payment.id });
          if (deliveryError) throw deliveryError;
        }
      } else if (mapped !== payment.status) {
        const { error } = await adminClient
          .from('binance_payments')
          .update({ status: mapped, raw: remote })
          .eq('id', payment.id)
          .eq('status', payment.status);
        if (error) throw error;
      }
    }

    return json({ returnCode: 'SUCCESS', returnMessage: null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error desconocido';
    console.error('[binance-pay-webhook]', message);
    return json({ returnCode: 'FAIL', returnMessage: message }, 500);
  }
});
