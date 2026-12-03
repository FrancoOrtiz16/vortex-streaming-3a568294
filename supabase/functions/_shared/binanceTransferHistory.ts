import jsonBigint from 'npm:json-bigint@1.0.0';

const parse = jsonBigint({ storeAsString: true, strict: true }).parse;

export function getReadOnlyReceiver(): string | null {
  const receiver = Deno.env.get('BINANCE_PAY_RECEIVER_ID')?.trim() ?? '';
  return /^[0-9]{5,20}$/.test(receiver) ? receiver : null;
}

export function getTransferConfig(payId = getReadOnlyReceiver()) {
  const receiverId = Deno.env.get('BINANCE_TRANSFER_RECEIVER_BINANCE_ID')?.trim() || payId;
  if (!payId || !receiverId || !/^[0-9]{5,32}$/.test(receiverId)) return null;

  // Keep the key and secret from the same credential pair during deployments.
  for (const [keyName, secretName] of [
    ['BINANCE_PAY_API_KEY', 'BINANCE_PAY_SECRET_KEY'],
    ['BINANCE_TRANSFER_API_KEY', 'BINANCE_TRANSFER_API_SECRET'],
    ['BINANCE_API_KEY', 'BINANCE_API_SECRET'],
  ]) {
    const apiKey = Deno.env.get(keyName)?.trim();
    const secret = Deno.env.get(secretName)?.trim();
    if (apiKey && secret) return { payId, receiverId, apiKey, secret };
  }
  return null;
}

type Config = NonNullable<ReturnType<typeof getTransferConfig>>;

interface PayMovement {
  transactionId?: unknown;
  orderId?: unknown;
  transactionTime?: unknown;
  amount?: unknown;
  orderType?: unknown;
  currency?: unknown;
  status?: unknown;
  receiverInfo?: { binanceId?: unknown; payId?: unknown };
  payerInfo?: { binanceId?: unknown };
}

function matchPayMovement(row: PayMovement | null, config: Config, startTime: number, endTime: number) {
  if (!row || row.orderType !== 'C2C' || row.currency !== 'USDT' || row.payerInfo?.binanceId != null) return null;

  const receiverId = row.receiverInfo?.binanceId;
  const payId = row.receiverInfo?.payId;
  if (receiverId == null && payId == null) return null;
  if (receiverId != null && String(receiverId) !== config.receiverId) return null;
  if (payId != null && String(payId) !== config.payId) return null;

  const transactionId = typeof row.transactionId === 'string' ? row.transactionId.trim() : '';
  const orderId = typeof row.orderId === 'string' && /^[0-9]{18}$/.test(row.orderId) ? row.orderId : null;
  const time = Number(row.transactionTime);
  const amount = typeof row.amount === 'string' ? row.amount : '';
  const state = String(row.status ?? '').toUpperCase();
  if ((state && !['SUCCESS', 'COMPLETED', 'PAID'].includes(state))
    || !transactionId || !/^\d{1,15}(?:\.\d{1,18})?$/.test(amount)
    || !/[1-9]/.test(amount) || !Number.isSafeInteger(time) || time < startTime || time > endTime) {
    return null;
  }
  return {
    transaction_id: transactionId, order_id: orderId, transferred_at: new Date(time).toISOString(),
    amount, currency: 'USDT', recipient: config.payId,
  };
}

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

  return result.data.flatMap((row: PayMovement | null) => {
    const movement = matchPayMovement(row, config, startTime, endTime);
    return movement ? [movement] : [];
  });
}
