import { timingSafeEqual } from 'node:crypto';
import { isBinanceRelayNeeded } from '../_shared/binanceRegion.ts';
import { fetchBinanceTransfers, getTransferConfig } from '../_shared/binanceTransferHistory.ts';

Deno.serve(async (req) => {
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const secret = Deno.env.get('BINANCE_PAY_REGION_RELAY_SECRET');
  if (!secret || secret.length < 32) return json({ error: 'Relay sin configurar' }, 503);
  const encoder = new TextEncoder();
  const expected = encoder.encode(`Bearer ${secret}`);
  const supplied = encoder.encode(req.headers.get('Authorization') ?? '');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return json({ error: 'No autorizado' }, 401);
  }
  // The relay makes a single direct provider call. It never forwards again.
  if (!Deno.env.get('SB_REGION') || isBinanceRelayNeeded()) {
    return json({ error: 'Región del relay no disponible' }, 503);
  }
  let range;
  try {
    range = await req.json();
  } catch {
    return json({ error: 'Ventana inválida' }, 400);
  }
  const { startTime, endTime } = range ?? {};
  if (!Number.isSafeInteger(startTime) || !Number.isSafeInteger(endTime)
      || startTime < 0 || endTime < startTime || endTime - startTime > 20 * 60 * 1000 || endTime > Date.now() + 5000) {
    return json({ error: 'Ventana inválida' }, 400);
  }
  const config = getTransferConfig();
  if (!config) return json({ error: 'Historial sin configurar' }, 503);
  try {
    return json(await fetchBinanceTransfers(config, startTime, endTime));
  } catch (error) {
    console.error('[binance-pay-history]', error instanceof Error ? error.message : 'Error desconocido');
    return json({ error: 'Historial no disponible' }, 503);
  }
});
