import jsonBigint from 'npm:json-bigint@1.0.0';

const parse = jsonBigint({ storeAsString: true, strict: true }).parse;

export function getTransferConfig() {
  const payId = (Deno.env.get('BINANCE_PAY_RECEIVER_ID') ?? Deno.env.get('BINANCE_TRANSFER_PAY_ID'))?.trim() ?? '';
  const receiverId = Deno.env.get('BINANCE_TRANSFER_RECEIVER_BINANCE_ID')?.trim() || payId;
  const apiKey = Deno.env.get('BINANCE_PAY_API_KEY') ?? Deno.env.get('BINANCE_TRANSFER_API_KEY') ?? Deno.env.get('BINANCE_API_KEY');
  const secret = Deno.env.get('BINANCE_PAY_SECRET_KEY') ?? Deno.env.get('BINANCE_TRANSFER_API_SECRET') ?? Deno.env.get('BINANCE_API_SECRET');
  if (!/^\d{5,20}$/.test(payId) || !/^\d{5,32}$/.test(receiverId) || !apiKey || !secret) return null;
  return { payId, receiverId, apiKey, secret };
}

type Config = NonNullable<ReturnType<typeof getTransferConfig>>;

export async function fetchBinanceTransfers(config: Config, startTime: number, endTime: number) {
  const params = new URLSearchParams({
    startTime: String(startTime), endTime: String(endTime), limit: '100',
    timestamp: String(Date.now()), recvWindow: '5000',
  });
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(config.secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = await crypto.subtle.sign('HMAC', key, encoder.encode(params.toString()));
  const signature = Array.from(new Uint8Array(signed), (byte) => byte.toString(16).padStart(2, '0')).join('');
  params.set('signature', signature);
  const response = await fetch(`https://api.binance.com/sapi/v1/pay/transactions?${params}`, {
    headers: { 'X-MBX-APIKEY': config.apiKey },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Binance SAPI respondió HTTP ${response.status}`);
  const result = parse(await response.text());
  if (result?.success !== true || result.code !== '000000' || !Array.isArray(result.data)) {
    throw new Error('Binance SAPI devolvió un historial inválido');
  }
  // Binance provides no cursor. A full page is not proof of a unique match.
  if (result.data.length >= 100) throw new Error('Historial incompleto: se alcanzó el límite de Binance');

  return result.data.flatMap((row: Record<string, any>) => {
    const transactionId = typeof row.transactionId === 'string' ? row.transactionId.trim() : '';
    const orderId = typeof row.orderId === 'string' && /^\d{18}$/.test(row.orderId) ? row.orderId : null;
    const time = Number(row.transactionTime);
    const amount = typeof row.amount === 'string' ? row.amount : '';
    const receiverId = String(row.receiverInfo?.binanceId ?? '');
    const state = String(row.status ?? '').toUpperCase();
    // Binance documents payerInfo.binanceId for the sending side of C2C.
    // The receiving side gives the receiver's Binance ID and the payer name.
    if (row.orderType !== 'C2C' || row.payerInfo?.binanceId || !row.payerInfo?.name
      || receiverId !== config.receiverId || (row.receiverInfo?.payId && String(row.receiverInfo.payId) !== config.payId)
      || (state && !['SUCCESS', 'COMPLETED', 'PAID'].includes(state))
      || row.currency !== 'USDT' || !transactionId || !/^\d{1,15}(?:\.\d{1,18})?$/.test(amount)
      || !/[1-9]/.test(amount) || !Number.isSafeInteger(time) || time < startTime || time > endTime) {
      return [];
    }
    return [{ transaction_id: transactionId, order_id: orderId, transferred_at: new Date(time).toISOString(),
      amount, currency: 'USDT', recipient: config.payId }];
  });
}
