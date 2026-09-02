import { formatBs, formatUsd, uniqueInOrder } from './resellerCatalogMessage';

export interface GamingCatalogPriceRow {
  productId: string;
  gameName: string;
  packageName: string;
  configuredPrice: number;
  salePrice: number | null;
}

const TOP_DIVIDER = '━━━━━━━━━━━━━━━━━━━━━';
const SECTION_DIVIDER = '─────────────────────';

const priceLine = (label: string, salePrice: number, exchangeRate: number): string =>
  `• ${label}: ${formatUsd(salePrice)} / ${formatBs(salePrice * exchangeRate)} `;

const buildGameBlock = (gameName: string, gameRows: GamingCatalogPriceRow[], exchangeRate: number): string => {
  const lines = gameRows.map((row) => priceLine(row.packageName, row.salePrice as number, exchangeRate)).join('\n\n');
  return `🎮 ${gameName}\n${lines}`;
};

/**
 * Arma el bloque de precios del mensaje de catálogo gaming, agrupado por
 * juego (ej. "🎮 Free Fire" con una línea por recarga/paquete). Los
 * productos sin precio de venta propio configurado se omiten.
 */
export const buildGamingPriceListBlock = (rows: GamingCatalogPriceRow[], exchangeRate: number): string => {
  const priced = rows.filter((row) => row.salePrice !== null);
  if (priced.length === 0) return '';

  const gameNames = uniqueInOrder(priced.map((row) => row.gameName));
  const blocks = gameNames.map((gameName) =>
    buildGameBlock(gameName, priced.filter((row) => row.gameName === gameName), exchangeRate),
  );

  return `${TOP_DIVIDER}\n${blocks.join(`\n\n${SECTION_DIVIDER}\n`)}\n${TOP_DIVIDER}`;
};
