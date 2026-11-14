// Dominio público del sitio: lo usan el SEO (canonical, og:url), el sitemap y
// los enlaces que se arman fuera del navegador. Cambiarlo solo aquí.
export const SITE_URL = 'https://vortexstreaming.online';

export const PUBLIC_PATHS = ['/', '/streaming', '/gaming', '/terminos', '/hazte-reseller'];

// Public pages remain accessible, but are excluded from search results and sitemap.
export const NOINDEX_PATHS = ['/streaming', '/hazte-reseller'];
export const INDEXABLE_PATHS = PUBLIC_PATHS.filter((route) => !NOINDEX_PATHS.includes(route));
