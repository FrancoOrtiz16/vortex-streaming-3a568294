// CORS headers para las Edge Functions del proyecto.
// Se permite el dominio de producción (vortexstreaming.online, con y sin www), los dominios de preview/sandbox de
// Lovable (donde el admin también usa el panel) y localhost para desarrollo.
// Cualquier otro origen queda fuera: estas funciones manejan pagos,
// credenciales y notificaciones push.
export const ALLOWED_ORIGIN = 'https://vortexstreaming.online';

const ALLOWED_ORIGIN_PATTERNS: RegExp[] = [
  /^https:\/\/(www\.)?vortexstreaming\.online$/,
  /^https:\/\/vortex-streaming\.lovable\.app$/,
  /^https:\/\/[a-z0-9-]+\.lovable\.app$/i,
  /^https:\/\/[a-z0-9-]+\.lovableproject\.com$/i,
  /^http:\/\/localhost(:\d+)?$/,
  /^http:\/\/127\.0\.0\.1(:\d+)?$/,
];

export function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  return ALLOWED_ORIGIN_PATTERNS.some((re) => re.test(origin));
}

const BASE_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-push-trigger-secret',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  Vary: 'Origin',
};

/** Headers CORS para una petición concreta (refleja el origen si está permitido). */
export function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  return {
    ...BASE_HEADERS,
    'Access-Control-Allow-Origin': isAllowedOrigin(origin) ? (origin as string) : ALLOWED_ORIGIN,
  };
}

/** Compatibilidad con las funciones que ya importan `corsHeaders` directamente. */
export const corsHeaders: Record<string, string> = {
  ...BASE_HEADERS,
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
};
