export interface CatalogPriceRow {
  serviceId: string;
  serviceName: string;
  categoryName: string;
  categorySortOrder: number;
  serviceSortOrder: number;
  configuredPrice: number;
  salePrice: number | null;
}

export const formatUsd = (value: number): string =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatBs = (value: number): string =>
  `${value.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.`;

const sortRows = (rows: CatalogPriceRow[]): CatalogPriceRow[] =>
  [...rows].sort((a, b) => a.categorySortOrder - b.categorySortOrder || a.serviceSortOrder - b.serviceSortOrder);

/**
 * Arma el bloque de precios del mensaje de catálogo, agrupado por categoría:
 * la primera categoría (menor sort_order, normalmente "Streaming") usa viñeta
 * 🔹 sin encabezado propio, y el resto usa 🔸 con el nombre de la categoría
 * como encabezado — replica el formato del mensaje de ejemplo, donde
 * "Servicios adicionales" es simplemente el nombre de esa categoría.
 * Los servicios sin precio de venta propio configurado se omiten.
 */
export const buildPriceListBlock = (rows: CatalogPriceRow[], exchangeRate: number): string => {
  const priced = sortRows(rows).filter((row) => row.salePrice !== null);
  if (priced.length === 0) return '';

  const categoriesInOrder: string[] = [];
  priced.forEach((row) => {
    if (!categoriesInOrder.includes(row.categoryName)) categoriesInOrder.push(row.categoryName);
  });

  return categoriesInOrder
    .map((categoryName, categoryIndex) => {
      const bullet = categoryIndex === 0 ? '🔹' : '🔸';
      const items = priced
        .filter((row) => row.categoryName === categoryName)
        .map((row) => {
          const salePrice = row.salePrice as number;
          return `${bullet} ${row.serviceName}: ${formatUsd(salePrice)} / ${formatBs(salePrice * exchangeRate)} `;
        })
        .join('\n\n');

      return categoryIndex === 0 ? items : `${categoryName}\n${items}`;
    })
    .join('\n\n');
};
