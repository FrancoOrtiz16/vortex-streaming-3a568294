// Binance answers with 18-digit identifiers that a JSON double cannot hold
// exactly, so integer literals that would lose precision are quoted and kept
// as strings before parsing. No external package is needed for this.
export function parseBinanceJson(text: string): any {
  return JSON.parse(quoteUnsafeIntegers(text));
}

function quoteUnsafeIntegers(text: string): string {
  let out = '';
  let i = 0;
  let inString = false;
  let escaped = false;
  let prev = '';

  while (i < text.length) {
    const ch = text[i];

    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      prev = ch;
      i += 1;
      continue;
    }

    const startsNumber = ch === '-' || (ch >= '0' && ch <= '9');
    if (startsNumber && (prev === ':' || prev === '[' || prev === ',' || prev === '')) {
      let j = ch === '-' ? i + 1 : i;
      while (j < text.length && text[j] >= '0' && text[j] <= '9') j += 1;
      let integer = true;
      if (text[j] === '.') {
        integer = false;
        j += 1;
        while (j < text.length && text[j] >= '0' && text[j] <= '9') j += 1;
      }
      if (text[j] === 'e' || text[j] === 'E') {
        integer = false;
        j += 1;
        if (text[j] === '+' || text[j] === '-') j += 1;
        while (j < text.length && text[j] >= '0' && text[j] <= '9') j += 1;
      }
      const token = text.slice(i, j);
      const digits = token.startsWith('-') ? token.slice(1) : token;
      const unsafe = integer && digits.length > 0 && !Number.isSafeInteger(Number(token));
      out += unsafe ? `"${token}"` : token;
      prev = '#';
      i = j;
      continue;
    }

    out += ch;
    if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') prev = ch;
    i += 1;
  }

  return out;
}

export function getReadOnlyReceiver(): string | null {
  const receiver = (Deno.env.get('BINANCE_PAY_RECEIVER_ID')?.trim()
    || Deno.env.get('BINANCE_TRANSFER_PAY_ID')?.trim()) ?? '';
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
  if (!row || row.orderType !== 'C2C' || row.currency !== 'USDT') return null;
  // Incoming transfers carry the sender's Binance ID; only our own ID marks an outgoing one.
  const payerId = row.payerInfo?.binanceId == null ? null : String(row.payerInfo.binanceId);
  if (payerId !== null && (payerId === config.receiverId || payerId === config.payId)) return null;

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
  const result = parseBinanceJson(await response.text());
  if (result?.success !== true || result.code !== '000000' || !Array.isArray(result.data)) {
    throw new Error('Binance SAPI devolvió un historial inválido');
  }
  // Binance provides no cursor. A full page is not proof of a unique match.
  if (result.data.length >= 100) throw new Error('Historial incompleto: se alcanzó el límite de Binance');

  console.log('[binance-history]', JSON.stringify(result.data.map((r: PayMovement | null) => ({
    type: r?.orderType, cur: r?.currency, amt: r?.amount, st: r?.status, t: r?.transactionTime,
    rx: r?.receiverInfo?.binanceId != null, rxMatch: String(r?.receiverInfo?.binanceId ?? '') === config.receiverId,
    payMatch: String(r?.receiverInfo?.payId ?? '') === config.payId, payer: r?.payerInfo?.binanceId != null,
  }))));
  return result.data.flatMap((row: PayMovement | null) => {
    const movement = matchPayMovement(row, config, startTime, endTime);
    return movement ? [movement] : [];
  });
}
