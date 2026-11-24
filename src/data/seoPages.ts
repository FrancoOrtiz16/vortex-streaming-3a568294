/**
 * Título y descripción de las páginas públicas que indexa Google.
 *
 * Una sola fuente para dos lugares: el hook useSEO (lo que se ve con la web
 * ya cargada) y el plugin seoPrerenderPlugin (el HTML que recibe Google antes
 * de ejecutar JavaScript). Si cambias un texto acá, cambia en los dos.
 *
 * Regla: ningún texto indexable usa la palabra "streaming" (ver
 * docs en seoPrerenderPlugin).
 */

export interface SeoPage {
  path: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
}

export const HOME_SEO: SeoPage = {
  path: '/',
  title: 'Vortex | Catálogo digital y recargas en Venezuela',
  description:
    'Catálogo digital y recargas de juegos en Venezuela. Pagos en dólares o bolívares y atención por WhatsApp.',
  h1: 'Catálogo digital y recargas en Venezuela',
  intro:
    'Planes digitales, combos y recargas de juegos con precio en dólares y su equivalente en bolívares del día. Pagas con pago móvil, transferencia o Binance, subes el comprobante y nosotros lo verificamos.',
};

export const GAMING_SEO: SeoPage = {
  path: '/gaming',
  title: 'Recargas de juegos en Venezuela: Free Fire, PUBG y más | Vortex',
  description:
    'Recargas de juegos en Venezuela con pago en dólares o bolívares y entrega por ID de jugador.',
  h1: 'Recargas de juegos en Venezuela',
  intro:
    'Recargas de diamantes de Free Fire, UC de PUBG Mobile, Mobile Legends, Honor of Kings y gift cards de Steam, PlayStation, Google Play y Apple. Solo necesitas tu ID de jugador: pagas en bolívares o dólares y acreditamos la recarga tras verificar el pago.',
};

export const TERMS_SEO: SeoPage = {
  path: '/terminos',
  title: 'Términos y Condiciones | Vortex',
  description:
    'Consulta las condiciones de uso, pagos y atención para los servicios del catálogo digital de Vortex.',
  h1: 'Términos y Condiciones',
  intro:
    'Condiciones de uso, pagos, entregas, garantías y atención de los servicios del catálogo digital de Vortex.',
};
