// CORS headers para las Edge Functions públicas del proyecto.
// Restringido al dominio real de producción: estas funciones manejan pagos,
// credenciales y notificaciones push, y no hay ningún motivo legítimo para
// que un origen distinto a la propia app las invoque desde un navegador.
export const ALLOWED_ORIGIN = 'https://vortex-streaming.lovable.app';

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};
