import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor, isAllowedOrigin } from '../_shared/cors.ts';
import { readOnlyCheckoutDetails } from '../_shared/binanceCheckoutDetails.ts';
import { queryBinanceOrder, mapBinanceStatus } from '../_shared/binancePay.ts';
import { fetchRegionalBinanceTransfers } from '../_shared/binanceRegion.ts';
import { getTransferConfig } from '../_shared/binanceTransferHistory.ts';

const TRANSFER_GRACE_MS = 10 * 60 * 1000;
// Keep in sync with check_read_only_binance_payment's 24-hour extended window.
const EXTENDED_LOOKBACK_MS = 24 * 60 * 60 * 1000;

Deno.serve(async (req) => {
  const headers = corsHeadersFor(req);
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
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

    let payload: { paymentId?: string; retryDelivery?: boolean; binanceOrderId?: string; reference?: string; action?: 'cancel' | 'resume'; extended?: boolean };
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
      .select('id, user_id, merchant_trade_no, status, payment_channel, transfer_state, created_at, transfer_expires_at, recipient_pay_id, amount, checkout_url, delivery_status, read_only_reference_required, transfer_discount_percentage, transfer_discount_amount, transfer_discount_source')
      .eq('id', paymentId)
      .maybeSingle();

    if (paymentError) {
      console.error('[binance-pay-verify] lookup error:', paymentError.message);
      return json({ error: 'No se pudo consultar el pago' }, 500);
    }
    if (!payment) return json({ error: 'Pago no encontrado' }, 404);
    if (payment.user_id !== userData.user.id) return json({ error: 'No autorizado' }, 403);

    const getDelivery = async (retry: boolean) => {
      if (!retry) return payment.delivery_status ?? 'manual';
      const { data, error } = await adminClient.rpc('retry_binance_delivery', { p_payment_id: payment.id });
      if (error) throw error;
      return data;
    };
    if (payload.action === 'resume') {
      const readOnly = payment.payment_channel === 'transfer' ? readOnlyCheckoutDetails(payment) : undefined;
      return json({
        paymentId: payment.id,
        status: payment.status,
        channel: payment.payment_channel,
        receiver: payment.recipient_pay_id,
        expiresAt: payment.transfer_expires_at,
        amount: payment.amount,
        readOnly,
        checkoutUrl: payment.checkout_url,
        delivery: payment.delivery_status ?? 'manual',
      });
    }
    if (payment.status === 'paid' && payload.action === 'cancel') {
      return json({ status: 'paid', verificationIssue: 'payment_detected' });
    }
    if (payment.status === 'paid') {
      return json({ status: 'paid', alreadyConfirmed: true, delivery: await getDelivery(payload.retryDelivery === true) });
    }

    if (payment.payment_channel === 'transfer') {
      if (payment.status !== 'pending') return json({ status: payment.status });
      const config = getTransferConfig();
      if (!config || config.payId !== payment.recipient_pay_id) return json({ error: 'Pay ID sin configurar' }, 503);
      const reference = payload.reference ?? payload.binanceOrderId ?? null;
      if (reference !== null && (typeof reference !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(reference))) {
        return json({ error: 'Referencia de Binance inválida' }, 400);
      }
      const cancelling = payload.action === 'cancel';
      const { data: allowed, error: limitError } = await adminClient.rpc('check_and_increment_rate_limit', {
        _key: `binance-pay-${cancelling ? 'cancel' : 'verify'}:${userData.user.id}`,
        _max_count: cancelling ? 5 : 16, _window_seconds: 60,
      });
      if (limitError || !allowed) return json({ error: 'Espera un momento antes de consultar nuevamente.' }, 429);
      const checkedAt = Date.now();
      // «Consultar pago» (extended) also searches the 24 hours before the order, like a manual history lookup.
      const extended = payload.extended === true && !cancelling;
      const start = Date.parse(payment.created_at) - (extended ? EXTENDED_LOOKBACK_MS : 0);
      // Binance may list a last-second transfer late; check_read_only_binance_payment accepts 10 extra minutes.
      const end = Math.min(checkedAt, Date.parse(payment.transfer_expires_at) + TRANSFER_GRACE_MS);
      let history;
      try {
        history = await fetchRegionalBinanceTransfers(config, start, end);
      } catch (err) {
        console.error('[binance-pay-verify:history]', err instanceof Error ? err.message : 'error');
        return json({ error: 'El historial de Binance no está disponible. Tu orden sigue pendiente.' }, 503);
      }
      const { data, error } = await adminClient.rpc('check_read_only_binance_payment', {
        p_payment_id: payment.id, p_transfers: history, p_checked_through: new Date(checkedAt).toISOString(),
        p_reference: reference, p_cancel: cancelling, p_extended: extended,
      });
      if (error) throw error;
      return json(data);
    }
    if (payload.action === 'cancel') return json({ error: 'Esta orden no admite cancelación por Pay ID' }, 400);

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
