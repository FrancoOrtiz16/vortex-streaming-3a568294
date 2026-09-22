import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { queryBinanceOrder, mapBinanceStatus } from '../_shared/binancePay.ts';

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

    let payload: { paymentId?: string };
    try {
      payload = await req.json();
    } catch {
      return json({ error: 'Cuerpo de solicitud inválido' }, 400);
    }

    const paymentId = String(payload?.paymentId ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(paymentId)) {
      return json({ error: 'Identificador de pago inválido' }, 400);
    }

    const adminClient = createClient(supabaseUrl, serviceKey);
    const { data: payment, error: paymentError } = await adminClient
      .from('binance_payments')
      .select('id, user_id, merchant_trade_no, status, subscription_ids, amount')
      .eq('id', paymentId)
      .maybeSingle();

    if (paymentError) {
      console.error('[binance-pay-verify] lookup error:', paymentError.message);
      return json({ error: 'No se pudo consultar el pago' }, 500);
    }
    if (!payment) return json({ error: 'Pago no encontrado' }, 404);
    if (payment.user_id !== userData.user.id) return json({ error: 'No autorizado' }, 403);

    if (payment.status === 'paid') {
      return json({ status: 'paid', alreadyConfirmed: true });
    }

    const remote = await queryBinanceOrder(payment.merchant_trade_no);
    const mapped = mapBinanceStatus(remote?.status ?? '');

    if (mapped === payment.status) {
      return json({ status: mapped });
    }

    const update: Record<string, unknown> = { status: mapped, raw: remote as unknown };
    if (mapped === 'paid') update.paid_at = new Date().toISOString();

    const { error: updateError } = await adminClient
      .from('binance_payments')
      .update(update)
      .eq('id', payment.id);
    if (updateError) {
      console.error('[binance-pay-verify] update error:', updateError.message);
      return json({ error: 'No se pudo actualizar el pago' }, 500);
    }

    // El pago está verificado, pero la entrega sigue siendo MANUAL:
    // dejamos las suscripciones en 'pending_approval' y solo anotamos
    // en el historial que Binance ya confirmó el cobro.
    if (mapped === 'paid' && Array.isArray(payment.subscription_ids) && payment.subscription_ids.length > 0) {
      const { error: historyError } = await adminClient
        .from('payment_history')
        .update({
          method: 'Binance Pay',
          notes: JSON.stringify({
            binance_verified: true,
            merchant_trade_no: payment.merchant_trade_no,
            transaction_id: remote?.transactionId ?? null,
            verified_at: new Date().toISOString(),
          }),
        })
        .eq('user_id', payment.user_id)
        .in('subscription_id', payment.subscription_ids);
      if (historyError) console.warn('[binance-pay-verify] payment_history warn:', historyError.message);
    }

    return json({ status: mapped, transactionId: remote?.transactionId ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error desconocido';
    console.error('[binance-pay-verify]', message);
    return json({ error: 'No se pudo verificar el pago. Intenta de nuevo.' }, 500);
  }
});