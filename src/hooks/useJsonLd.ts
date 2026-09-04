import { useEffect } from 'react';

/**
 * Inyecta (y limpia al desmontar) un bloque <script type="application/ld+json">
 * identificado por `id`, para datos estructurados por ruta.
 */
export function useJsonLd(id: string, data: unknown | null) {
  useEffect(() => {
    if (!data) return;
    let el = document.getElementById(id) as HTMLScriptElement | null;
    if (!el) {
      el = document.createElement('script');
      el.id = id;
      el.type = 'application/ld+json';
      document.head.appendChild(el);
    }
    el.textContent = JSON.stringify(data);

    return () => {
      document.getElementById(id)?.remove();
    };
  }, [id, data]);
}
