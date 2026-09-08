/**
 * Detecta si la app corre en una superficie de preview de Lovable (el
 * iframe del editor, o la URL "id-preview--<uuid>....lovable.app" abierta
 * directo en una pestaña) en vez del sitio publicado
 * (vortex-streaming.lovable.app, ver SITE_URL en useSEO.ts) o un dominio
 * propio.
 *
 * Misma lógica de reconocimiento de host que
 * `src/integrations/supabase/previewAuthStorage.ts` (archivo autogenerado
 * por Lovable, no se toca) — reimplementada acá porque ese archivo no
 * expone la detección como función reutilizable y solo le interesa el caso
 * "embebido en el editor" (para saber si brokerear el storage por
 * postMessage). Acá interesa el caso más amplio "¿es una superficie de
 * preview?", embebida o no, para bloquear escrituras reales.
 */
const PREVIEW_ZONES = ['lovableproject.com', 'lovableproject-dev.com', 'lovable.app', 'gpt-eng.com', 'gptengineer.run'];
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

export function isLovablePreviewHost(hostname: string): boolean {
  const onPreviewZone = PREVIEW_ZONES.some((zone) => hostname === zone || hostname.endsWith('.' + zone));
  if (!onPreviewZone) return false;

  // vortex-streaming.lovable.app (el sitio publicado real) no matchea
  // ninguno de los dos patrones de abajo, porque no arranca con
  // "id-preview--"/"project--" ni es un UUID pelado — solo las superficies
  // de preview de Lovable siguen ese naming.
  const projectId =
    hostname.match(new RegExp('^(?:id-preview(?:-[a-z0-9]+)?|project)--(' + UUID + ')(?:-dev)?(?=\\.|$)', 'i'))?.[1]
    ?? hostname.match(new RegExp('^(' + UUID + ')(?=[.-])', 'i'))?.[1];

  return Boolean(projectId);
}

export function isLovablePreviewEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  return isLovablePreviewHost(window.location.hostname);
}
