/**
 * Helpers compartidos para que las consultas periódicas de fondo no
 * despierten la base de datos cuando nadie está mirando la pestaña
 * (pestaña oculta, minimizada o celular bloqueado). Al volver a la
 * pestaña se refresca enseguida, así los datos no quedan viejos.
 */
export function isPageVisible(): boolean {
  if (typeof document === 'undefined') return true;
  return document.visibilityState !== 'hidden';
}

/** Ejecuta `callback` cada vez que la pestaña vuelve a estar visible.
 * Devuelve la función para dejar de escuchar. */
export function onPageVisible(callback: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const handler = () => {
    if (isPageVisible()) callback();
  };
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}

/** setInterval que solo corre `callback` con la pestaña visible, y además
 * lo corre al volver a la pestaña. Devuelve la función de limpieza. */
export function setVisibleInterval(callback: () => void, ms: number): () => void {
  const id = setInterval(() => {
    if (isPageVisible()) callback();
  }, ms);
  const stopListening = onPageVisible(callback);
  return () => {
    clearInterval(id);
    stopListening();
  };
}
