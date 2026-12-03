import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { queryBinanceOrder, mapBinanceStatus } from '../_shared/binancePay.ts';
import { reconcilePendingTransfers } from '../_shared/binanceTransferReconcile.ts';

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

    let payload: { paymentId?: string; retryDelivery?: boolean; binanceOrderId?: string };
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
      .select('id, user_id, merchant_trade_no, status, payment_channel, transfer_state')
      .eq('id', paymentId)
      .maybeSingle();

    if (paymentError) {
      console.error('[binance-pay-verify] lookup error:', paymentError.message);
      return json({ error: 'No se pudo consultar el pago' }, 500);
    }
    if (!payment) return json({ error: 'Pago no encontrado' }, 404);
    if (payment.user_id !== userData.user.id) return json({ error: 'No autorizado' }, 403);

    const getDelivery = async (retry: boolean) => {
      if (!retry) {
        const { data, error } = await adminClient.from('binance_payments')
          .select('delivery_status').eq('id', payment.id).single();
        if (error) throw error;
        return data.delivery_status ?? 'manual';
      }
      const { data, error } = await adminClient.rpc('retry_binance_delivery', { p_payment_id: payment.id });
      if (error) throw error;
      return data;
    };
    if (payment.status === 'paid') {
      return json({ status: 'paid', alreadyConfirmed: true, delivery: await getDelivery(payload.retryDelivery === true) });
    }

    if (payment.payment_channel === 'transfer') {
      if (payload.binanceOrderId !== undefined) {
        if (!/^[0-9]{18}$/.test(payload.binanceOrderId) || !['ambiguous', 'used'].includes(payment.transfer_state)) {
          return json({ error: 'El Id. de orden solo se solicita cuando hay coincidencias ambiguas.' }, 400);
        }
        const { error } = await adminClient.from('binance_payments')
          .update({ requested_binance_order_id: payload.binanceOrderId })
          .eq('id', payment.id).eq('status', 'pending').in('transfer_state', ['ambiguous', 'used']);
        if (error) throw error;
      }
      // On-demand check: only runs while a buyer is waiting on this payment.
      try {
        await reconcilePendingTransfers(adminClient);
      } catch (error) {
        console.error('[binance-pay-verify:transfer]', error instanceof Error ? error.message : error);
      }
      const { data: fresh, error: freshError } = await adminClient.from('binance_payments')
        .select('status, transfer_state').eq('id', payment.id).single();
      if (freshError) throw freshError;
      if (fresh.status === 'paid') {
        return json({ status: 'paid', delivery: await getDelivery(true) });
      }
      return json({ status: fresh.status, transferState: fresh.transfer_state });
    }

    const remote = await queryBinanceOrder(payment.merchant_trade_no);
    const mapped = mapBinanceStatus(remote?.status ?? '');

    if (mapped === 'paid') {
      const { data: confirmed, error } = await adminClient.rpc('confirm_binance_payment', {
        p_payment_id: payment.id,
        p_remote: remote,
      });
      if (error) throw error;
      return json({ status: 'paid', alreadyConfirmed: !confirmed, delivery: await getDelivery(Boolean(confirmed) || payload.retryDelivery === true), transactionId: remote?.transactionId ?? null });
    }

    if (mapped !== payment.status) {
      const { error } = await adminClient
        .from('binance_payments')
        .update({ status: mapped, raw: remote })
        .eq('id', payment.id)
        .eq('status', payment.status);
      if (error) throw error;
    }

    return json({ status: mapped, transactionId: remote?.transactionId ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error desconocido';
    console.error('[binance-pay-verify]', message);
    return json({ error: 'No se pudo verificar el pago. Intenta de nuevo.' }, 500);
  }
});
