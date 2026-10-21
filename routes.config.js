export const PUBLIC_PATHS = ['/', '/streaming', '/gaming', '/terminos', '/hazte-reseller'];

// Public pages remain accessible, but are excluded from search results and sitemap.
export const NOINDEX_PATHS = ['/streaming', '/hazte-reseller'];
export const INDEXABLE_PATHS = PUBLIC_PATHS.filter((route) => !NOINDEX_PATHS.includes(route));
