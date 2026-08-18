export interface CatalogPriceRow {
  serviceId: string;
  serviceName: string;
  groupName: string;
  categoryName: string;
  categorySortOrder: number;
  serviceSortOrder: number;
  durationLabel: string | null;
  configuredPrice: number;
  salePrice: number | null;
}

export const formatUsd = (value: number): string =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatBs = (value: number): string =>
  `${value.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs.`;

/** Ej. "Disney+ Perfil (30 Días)", o solo "Disney+ Perfil" si no hay duración. */
export const formatServiceLabel = (row: Pick<CatalogPriceRow, 'serviceName' | 'durationLabel'>): string =>
  row.durationLabel ? `${row.serviceName} (${row.durationLabel})` : row.serviceName;

const sortRows = (rows: CatalogPriceRow[]): CatalogPriceRow[] =>
  [...rows].sort((a, b) => a.categorySortOrder - b.categorySortOrder || a.serviceSortOrder - b.serviceSortOrder);

export const uniqueInOrder = (values: string[]): string[] => {
  const seen: string[] = [];
  values.forEach((value) => {
    if (!seen.includes(value)) seen.push(value);
  });
  return seen;
};

/**
 * Arma el bloque de precios del mensaje de catálogo:
 * - Agrupado por categoría: la primera (menor sort_order, normalmente
 *   "Streaming") usa viñeta 🔹 sin encabezado propio, y el resto usa 🔸 con
 *   el nombre de la categoría como encabezado.
 * - Dentro de cada categoría, los servicios se sub-agrupan por group_name
 *   (ej. las 4 variantes de "Netflix", o los 2 planes de "Disney+ Perfil").
 *   Un grupo con más de un plan muestra el nombre del grupo en negrita una
 *   sola vez; si todos los planes del grupo comparten el mismo nombre (solo
 *   se diferencian por duración), cada línea muestra únicamente la duración
 *   en vez de repetir el nombre. Todo plan siempre indica su duración.
 * Los servicios sin precio de venta propio configurado se omiten.
 */
export const buildPriceListBlock = (rows: CatalogPriceRow[], exchangeRate: number): string => {
  const priced = sortRows(rows).filter((row) => row.salePrice !== null);
  if (priced.length === 0) return '';

  const categoriesInOrder = uniqueInOrder(priced.map((row) => row.categoryName));

  return categoriesInOrder
    .map((categoryName, categoryIndex) => {
      const bullet = categoryIndex === 0 ? '🔹' : '🔸';
      const categoryRows = priced.filter((row) => row.categoryName === categoryName);
      const groupNames = uniqueInOrder(categoryRows.map((row) => row.groupName));

      const groupsBlock = groupNames
        .map((groupName) => {
          const groupRows = categoryRows.filter((row) => row.groupName === groupName);
          const sameName = groupRows.every((row) => row.serviceName === groupRows[0].serviceName);

          const lines = groupRows
            .map((row) => {
              const salePrice = row.salePrice as number;
              const label =
                groupRows.length > 1 && sameName
                  ? row.durationLabel || row.serviceName
                  : formatServiceLabel(row);
              return `${bullet} ${label}: ${formatUsd(salePrice)} / ${formatBs(salePrice * exchangeRate)} `;
            })
            .join('\n\n');

          return groupRows.length > 1 ? `*${groupName}*\n${lines}` : lines;
        })
        .join('\n\n');

      return categoryIndex === 0 ? groupsBlock : `*${categoryName}*\n${groupsBlock}`;
    })
    .join('\n\n');
};
