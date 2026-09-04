/**
 * Contenido editorial de las páginas de producto por juego (/gaming/:slug).
 *
 * `gameName` debe coincidir EXACTAMENTE con `gaming_products.game_name` en la
 * base de datos: los precios, denominaciones y datos requeridos se leen de ahí,
 * nunca se escriben a mano acá.
 */

export interface GameLanding {
  slug: string;
  /** Debe coincidir con gaming_products.game_name */
  gameName: string;
  /** Título del <title> (se le agrega la marca) */
  title: string;
  description: string;
  h1: string;
  intro: string;
  /** Qué datos necesita el cliente para recibir la recarga */
  requirements: string[];
  faqs: { q: string; a: string }[];
}

const PAGO_VE =
  'Puedes pagar con pago móvil o transferencia bancaria en bolívares (la conversión usa la tasa del día que publicamos en la tienda), con Binance o en dólares en efectivo coordinando por WhatsApp.';

const ENTREGA =
  'Cada pedido se procesa de forma manual y verificada: apenas confirmamos el pago acreditamos la recarga y te avisamos por WhatsApp.';

export const GAME_LANDINGS: GameLanding[] = [
  {
    slug: 'free-fire',
    gameName: 'Free Fire',
    title: 'Recarga de Diamantes Free Fire en Venezuela',
    description:
      'Recarga diamantes de Free Fire en Venezuela con pago móvil, transferencia en bolívares o Binance. Solo necesitas tu ID de jugador y acreditamos en minutos.',
    h1: 'Recarga de diamantes de Free Fire en Venezuela',
    intro:
      'Compra diamantes de Free Fire desde Venezuela sin tarjeta internacional. Elige la denominación que necesitas, paga en bolívares o dólares y recibe la recarga directamente en tu cuenta con solo darnos tu ID de jugador.',
    requirements: ['ID de jugador de Free Fire (aparece en tu perfil dentro del juego)'],
    faqs: [
      {
        q: '¿Cómo recargo diamantes de Free Fire en Venezuela?',
        a: 'Eliges la cantidad de diamantes en esta página, nos envías tu ID de jugador, pagas con pago móvil, transferencia o Binance y subes el comprobante. Al verificarlo acreditamos los diamantes en tu cuenta.',
      },
      {
        q: '¿Puedo pagar en bolívares?',
        a: PAGO_VE,
      },
      {
        q: '¿Necesito dar mi contraseña?',
        a: 'No. Para recargar diamantes solo hace falta tu ID de jugador; nunca pedimos contraseñas ni códigos de acceso a tu cuenta.',
      },
    ],
  },
  {
    slug: 'pubg-mobile',
    gameName: 'PUBG Mobile',
    title: 'Recarga de UC de PUBG Mobile en Venezuela',
    description:
      'Compra UC de PUBG Mobile en Venezuela pagando con pago móvil, transferencia en bolívares o Binance. Recarga por ID de jugador con entrega rápida.',
    h1: 'Recarga de UC de PUBG Mobile en Venezuela',
    intro:
      'Recarga Unknown Cash (UC) para PUBG Mobile desde Venezuela sin necesidad de tarjeta de crédito internacional. Escoge tu paquete de UC, pagas en bolívares o dólares y acreditamos la recarga con tu ID de jugador.',
    requirements: ['ID de jugador de PUBG Mobile'],
    faqs: [
      {
        q: '¿Cuánto tarda la recarga de UC?',
        a: ENTREGA,
      },
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      {
        q: '¿Dónde encuentro mi ID de PUBG Mobile?',
        a: 'Abre el juego, entra a tu perfil y copia el número que aparece bajo tu nombre de usuario. Ese es el ID que necesitamos para acreditar los UC.',
      },
    ],
  },
  {
    slug: 'mobile-legends',
    gameName: 'Mobile Legends',
    title: 'Recarga de Diamantes Mobile Legends en Venezuela',
    description:
      'Recarga diamantes de Mobile Legends: Bang Bang en Venezuela con pago móvil, transferencia o Binance. Necesitas tu ID de usuario y de servidor.',
    h1: 'Recarga de diamantes de Mobile Legends en Venezuela',
    intro:
      'Compra diamantes para Mobile Legends: Bang Bang desde Venezuela. Elige tu paquete, envíanos tu ID de usuario y de servidor y paga en bolívares o dólares; la recarga entra directo a tu cuenta.',
    requirements: ['ID de usuario de Mobile Legends', 'ID de servidor (el número entre paréntesis en tu perfil)'],
    faqs: [
      {
        q: '¿Qué datos necesito para recargar Mobile Legends?',
        a: 'Tu ID de usuario y el ID de servidor. Ambos aparecen en tu perfil dentro del juego, con el formato 123456789 (1234).',
      },
      { q: '¿Puedo pagar en bolívares?', a: PAGO_VE },
      { q: '¿Cuánto tarda?', a: ENTREGA },
    ],
  },
  {
    slug: 'honor-of-kings',
    gameName: 'Honor Of Kings',
    title: 'Recarga de Fichas Honor of Kings en Venezuela',
    description:
      'Recarga fichas de Honor of Kings en Venezuela pagando con pago móvil, transferencia en bolívares o Binance. Recarga por ID de jugador.',
    h1: 'Recarga de Honor of Kings en Venezuela',
    intro:
      'Recarga tu cuenta de Honor of Kings desde Venezuela sin tarjeta internacional. Elige la denominación, envíanos tu ID de jugador y paga con los métodos locales que ya usas todos los días.',
    requirements: ['ID de jugador de Honor of Kings'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cuánto tarda la entrega?', a: ENTREGA },
    ],
  },
  {
    slug: 'blood-strike',
    gameName: 'Blood Strike',
    title: 'Recarga de Blood Strike en Venezuela',
    description:
      'Recarga oro de Blood Strike en Venezuela con pago móvil, transferencia en bolívares o Binance. Solo necesitas tu ID de jugador.',
    h1: 'Recarga de Blood Strike en Venezuela',
    intro:
      'Compra recargas para Blood Strike desde Venezuela. Elige el paquete, danos tu ID de jugador y paga en bolívares o dólares; nosotros acreditamos la recarga en tu cuenta.',
    requirements: ['ID de jugador de Blood Strike'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cuánto tarda la entrega?', a: ENTREGA },
    ],
  },
  {
    slug: 'delta-force',
    gameName: 'Delta Force',
    title: 'Recarga de Delta Force en Venezuela',
    description:
      'Recargas de Delta Force en Venezuela con pago móvil, transferencia en bolívares o Binance. Recarga por ID de jugador con entrega verificada.',
    h1: 'Recarga de Delta Force en Venezuela',
    intro:
      'Recarga tu cuenta de Delta Force desde Venezuela pagando con métodos locales. Selecciona la denominación, comparte tu ID de jugador y listo.',
    requirements: ['ID de jugador de Delta Force'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cuánto tarda la entrega?', a: ENTREGA },
    ],
  },
  {
    slug: 'roblox',
    gameName: 'Roblox',
    title: 'Comprar Robux de Roblox en Venezuela',
    description:
      'Compra Robux para Roblox en Venezuela pagando con pago móvil, transferencia en bolívares o Binance. Entrega verificada y soporte por WhatsApp.',
    h1: 'Comprar Robux en Venezuela',
    intro:
      'Consigue Robux para Roblox desde Venezuela sin tarjeta internacional. Escoge el monto, paga en bolívares o dólares y coordinamos la entrega contigo por WhatsApp.',
    requirements: ['Usuario de Roblox o correo asociado, según el paquete'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cuánto tarda la entrega?', a: ENTREGA },
    ],
  },
  {
    slug: 'steam',
    gameName: 'Steam',
    title: 'Gift Card de Steam en Venezuela',
    description:
      'Compra saldo y gift cards de Steam en Venezuela pagando con pago móvil, transferencia en bolívares o Binance. Código enviado por WhatsApp.',
    h1: 'Gift cards y saldo de Steam en Venezuela',
    intro:
      'Compra saldo de Steam desde Venezuela sin tarjeta internacional. Elige la denominación, paga en bolívares o dólares y te enviamos el código para que lo canjees en tu cuenta.',
    requirements: ['Correo o WhatsApp donde recibir el código'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cómo recibo el código?', a: ENTREGA },
    ],
  },
  {
    slug: 'playstation-network',
    gameName: 'PSN Network',
    title: 'Gift Card de PlayStation Network en Venezuela',
    description:
      'Compra gift cards de PlayStation Network (PSN) en Venezuela con pago móvil, transferencia en bolívares o Binance. Código enviado tras verificar el pago.',
    h1: 'Gift cards de PlayStation Network en Venezuela',
    intro:
      'Recarga tu billetera de PlayStation desde Venezuela. Elige la denominación de PSN que necesitas, paga con métodos locales y recibe tu código para canjearlo en la consola o en la web.',
    requirements: ['Correo o WhatsApp donde recibir el código'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cómo recibo el código?', a: ENTREGA },
    ],
  },
  {
    slug: 'xbox-game-pass',
    gameName: 'Xbox Game Pass',
    title: 'Xbox Game Pass en Venezuela',
    description:
      'Compra Xbox Game Pass en Venezuela pagando con pago móvil, transferencia en bolívares o Binance. Entrega verificada y soporte por WhatsApp.',
    h1: 'Xbox Game Pass en Venezuela',
    intro:
      'Activa tu suscripción de Xbox Game Pass desde Venezuela sin tarjeta internacional. Elige el plan, paga en bolívares o dólares y coordinamos la entrega por WhatsApp.',
    requirements: ['Correo o WhatsApp donde recibir la entrega'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cuánto tarda la entrega?', a: ENTREGA },
    ],
  },
  {
    slug: 'google-play',
    gameName: 'Google Play',
    title: 'Gift Card de Google Play en Venezuela',
    description:
      'Compra códigos de Google Play en Venezuela con pago móvil, transferencia en bolívares o Binance. Ideal para recargar juegos y apps de Android.',
    h1: 'Gift cards de Google Play en Venezuela',
    intro:
      'Compra saldo de Google Play desde Venezuela para recargar tus juegos y apps favoritas de Android. Paga en bolívares o dólares y te enviamos el código.',
    requirements: ['Correo o WhatsApp donde recibir el código'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cómo recibo el código?', a: ENTREGA },
    ],
  },
  {
    slug: 'apple',
    gameName: 'Apple',
    title: 'Gift Card de Apple / App Store en Venezuela',
    description:
      'Compra gift cards de Apple y App Store en Venezuela con pago móvil, transferencia en bolívares o Binance. Código enviado tras verificar el pago.',
    h1: 'Gift cards de Apple y App Store en Venezuela',
    intro:
      'Compra saldo de Apple desde Venezuela para recargar juegos de iOS, apps o suscripciones. Elige la denominación, paga con métodos locales y recibe tu código.',
    requirements: ['Correo o WhatsApp donde recibir el código'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cómo recibo el código?', a: ENTREGA },
    ],
  },
  {
    slug: 'ea-games',
    gameName: 'EA Games',
    title: 'Recargas y saldo de EA Games en Venezuela',
    description:
      'Compra saldo de EA Games en Venezuela pagando con pago móvil, transferencia en bolívares o Binance. Entrega verificada por WhatsApp.',
    h1: 'EA Games en Venezuela',
    intro:
      'Consigue saldo para EA Games desde Venezuela sin tarjeta internacional. Escoge la denominación, paga en bolívares o dólares y coordinamos la entrega.',
    requirements: ['Correo o WhatsApp donde recibir la entrega'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cuánto tarda la entrega?', a: ENTREGA },
    ],
  },
  {
    slug: 'zinli',
    gameName: 'Zinli',
    title: 'Recarga de Zinli en Venezuela',
    description:
      'Recarga tu cuenta Zinli en Venezuela pagando con pago móvil, transferencia en bolívares o Binance. Entrega verificada y soporte por WhatsApp.',
    h1: 'Recarga de Zinli en Venezuela',
    intro:
      'Recarga saldo en tu cuenta Zinli desde Venezuela pagando en bolívares. Elige el monto, envía el comprobante y acreditamos la recarga.',
    requirements: ['Correo o usuario asociado a tu cuenta Zinli'],
    faqs: [
      { q: '¿Cómo pago desde Venezuela?', a: PAGO_VE },
      { q: '¿Cuánto tarda la recarga?', a: ENTREGA },
    ],
  },
];

export const getGameLandingBySlug = (slug?: string) =>
  GAME_LANDINGS.find((g) => g.slug === slug);

export const GAME_LANDING_PATHS = GAME_LANDINGS.map((g) => `/gaming/${g.slug}`);
