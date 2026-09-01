/**
 * Recuperación de "Failed to fetch dynamically imported module" — pasa
 * cuando un deploy nuevo reemplaza los chunks con hash mientras el usuario
 * ya tenía la pestaña abierta: el bundle viejo en memoria intenta pedir un
 * chunk (ej. AdminAccess-XXXXX.js) que el deploy nuevo ya borró del
 * servidor. Ni reintentar el render ni el Service Worker lo arreglan — la
 * única solución real es recargar la página para traer un index.html
 * fresco que apunte a los hashes de chunk vigentes.
 */

const RELOAD_FLAG_KEY = 'vortex_chunk_reload_attempted';

const CHUNK_LOAD_ERROR_PATTERN =
  /fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|loading chunk [\w-]+ failed/i;

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return CHUNK_LOAD_ERROR_PATTERN.test(message);
}

/**
 * Recarga la página para resolver un chunk faltante. Se limita a un intento
 * por sesión de pestaña (sessionStorage) para no entrar en loop si el
 * problema persiste por otra causa (deploy roto, sin conexión). Devuelve
 * false cuando ya se intentó antes y no vuelve a recargar.
 */
export function recoverFromChunkLoadError(): boolean {
  try {
    if (sessionStorage.getItem(RELOAD_FLAG_KEY)) return false;
    sessionStorage.setItem(RELOAD_FLAG_KEY, '1');
  } catch {
    // sessionStorage no disponible (modo privado estricto, etc.): recargar
    // igual una vez es mejor que quedar con la pantalla rota.
  }
  window.location.reload();
  return true;
}

/** Una vez que la app monta con éxito, habilita de nuevo la auto-recuperación para el próximo deploy. */
export function clearChunkLoadRecoveryFlag(): void {
  try {
    sessionStorage.removeItem(RELOAD_FLAG_KEY);
  } catch {
    // ignore
  }
}

/** Vite dispara este evento en window cuando falla el preload de un chunk dinámico. */
export function installChunkLoadRecovery(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', () => {
    recoverFromChunkLoadError();
  });
}
