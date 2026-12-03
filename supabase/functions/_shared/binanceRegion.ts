import { fetchBinanceTransfers, getTransferConfig } from './binanceTransferHistory.ts';

const relayRegion = 'sa-east-1';

export function isBinanceRelayNeeded(region = Deno.env.get('SB_REGION')) {
  return region?.startsWith('us-') ?? false;
}

export async function fetchRegionalBinanceTransfers(
  config: NonNullable<ReturnType<typeof getTransferConfig>>,
  startTime: number,
  endTime: number,
): ReturnType<typeof fetchBinanceTransfers> {
  if (!isBinanceRelayNeeded()) {
    try {
      return await fetchBinanceTransfers(config, startTime, endTime);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'Binance SAPI respondió HTTP 451') throw error;
    }
  }

  const secret = Deno.env.get('BINANCE_PAY_REGION_RELAY_SECRET');
  const projectUrl = Deno.env.get('SUPABASE_URL');
  if (!secret || !projectUrl) throw new Error('Relay regional de Binance sin configurar');
  const response = await fetch(new URL('/functions/v1/binance-pay-history', projectUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${secret}`,
      'x-region': relayRegion,
    },
    body: JSON.stringify({ startTime, endTime }),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Relay regional de Binance respondió HTTP ${response.status}`);
  const result = await response.json();
  if (!Array.isArray(result)) throw new Error('Respuesta inválida del relay regional de Binance');
  return result;
}
