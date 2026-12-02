// Utilidades compartidas para la integración con Binance Pay (Merchant API v3).

export const BINANCE_PAY_BASE = 'https://bpay.binanceapi.com';

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

async function hmacSha512Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return toHex(signature);
}

export function getBinanceCredentials() {
  const apiKey = Deno.env.get('BINANCE_PAY_API_KEY');
  const secretKey = Deno.env.get('BINANCE_PAY_SECRET_KEY');
  if (!apiKey || !secretKey) {
    throw new Error(
      'Binance Pay no está configurado. Faltan las credenciales del comercio (BINANCE_PAY_API_KEY / BINANCE_PAY_SECRET_KEY).',
    );
  }
  return { apiKey, secretKey };
}

export async function binancePayRequest<T = any>(
  path: string,
  body: Record<string, unknown>,
): Promise<T> {
  const { apiKey, secretKey } = getBinanceCredentials();
  const timestamp = Date.now().toString();
  const nonce = crypto.randomUUID().replace(/-/g, '').slice(0, 32);
  const payload = JSON.stringify(body);
  const signature = await hmacSha512Hex(secretKey, `${timestamp}\n${nonce}\n${payload}\n`);

  const response = await fetch(`${BINANCE_PAY_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'BinancePay-Timestamp': timestamp,
      'BinancePay-Nonce': nonce,
      'BinancePay-Certificate-SN': apiKey,
      'BinancePay-Signature': signature,
    },
    body: payload,
  });

  const text = await response.text();
  if (!response.ok) {
    console.error(`[binancePay] ${path} falló [${response.status}]: ${text}`);
    throw new Error(`Binance Pay respondió ${response.status}: ${text}`);
  }

  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Respuesta inválida de Binance Pay: ${text}`);
  }

  if (json?.status !== 'SUCCESS') {
    console.error('[binancePay] Respuesta no exitosa:', text);
    throw new Error(json?.errorMessage || 'Binance Pay rechazó la solicitud');
  }

  return json.data as T;
}

/** Binance signs notifications with the public certificate identified in the request. */
export async function verifyBinanceWebhookSignature(params: {
  timestamp: string;
  nonce: string;
  body: string;
  signature: string;
  certificateSerial: string;
}): Promise<boolean> {
  const certificates = await binancePayRequest<Array<{ certSerial: string; certPublic: string }>>(
    '/binancepay/openapi/certificates', {},
  );
  const certificate = certificates.find((candidate) => candidate.certSerial === params.certificateSerial);
  if (!certificate) return false;
  try {
    const pem = certificate.certPublic.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s/g, '');
    const key = await crypto.subtle.importKey('spki', Uint8Array.from(atob(pem), (byte) => byte.charCodeAt(0)),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key,
      Uint8Array.from(atob(params.signature), (byte) => byte.charCodeAt(0)),
      encoder.encode(`${params.timestamp}\n${params.nonce}\n${params.body}\n`));
  } catch {
    return false;
  }
}

export interface BinanceOrderStatus {
  status: string; // INITIAL | PENDING | PAID | CANCELED | ERROR | REFUNDING | REFUNDED | EXPIRED
  transactionId?: string;
  merchantTradeNo?: string;
  orderAmount?: string | number;
  totalFee?: string | number;
  currency?: string;
}

export async function queryBinanceOrder(merchantTradeNo: string): Promise<BinanceOrderStatus> {
  return await binancePayRequest<BinanceOrderStatus>('/binancepay/openapi/v2/order/query', {
    merchantTradeNo,
  });
}

/** Traduce el estado de Binance al estado interno de binance_payments. */
export function mapBinanceStatus(binanceStatus: string): 'pending' | 'paid' | 'expired' | 'failed' {
  switch ((binanceStatus || '').toUpperCase()) {
    case 'PAID':
      return 'paid';
    case 'EXPIRED':
      return 'expired';
    case 'CANCELED':
    case 'ERROR':
      return 'failed';
    default:
      return 'pending';
  }
}