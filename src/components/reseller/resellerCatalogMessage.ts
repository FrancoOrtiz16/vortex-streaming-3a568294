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

export const uniqueInOrder = (values: string[]): string[] => {
  const seen: string[] = [];
  values.forEach((value) => {
    if (!seen.includes(value)) seen.push(value);
  });
  return seen;
};

const TOP_DIVIDER = '━━━━━━━━━━━━━━━━━━━━━';
const SECTION_DIVIDER = '─────────────────────';

/** Agrupa categorías del catálogo bajo un mismo título de sección temática. */
const SECTIONS: { title: string; emoji: string; categories: string[] }[] = [
  { title: 'PANTALLAS & PLATAFORMAS', emoji: '🍿', categories: ['Streaming'] },
  { title: 'PRODUCTIVIDAD & COMBOS', emoji: '🎨', categories: ['Diseño / Productividad', 'Combos'] },
];

/** Emoji por familia de producto (group_name). Si una familia no está listada, se usa DEFAULT_FAMILY_EMOJI. */
const FAMILY_EMOJI: Record<string, string> = {
  Netflix: '🔴',
  'Disney+ Perfil': '🔹',
  'Max Perfil': '🟣',
  'Prime Video Perfil': '🔷',
  'Canva Pro': '🎨',
};
const DEFAULT_FAMILY_EMOJI = '🔹';

interface OrphanBucket {
  title: string;
  emoji: string;
  itemNoun?: string;
}

/** Dónde caen los servicios "sueltos" (sin compañeros de familia) de cada categoría. */
const ORPHAN_BUCKET: Record<string, OrphanBucket> = {
  Streaming: { title: 'Otros Servicios', emoji: '🟠', itemNoun: 'Perfil' },
  Combos: { title: 'Combos Especiales', emoji: '💥' },
};
const DEFAULT_ORPHAN_BUCKET: OrphanBucket = { title: 'Otros Servicios', emoji: '🔸' };

const sortRows = (rows: CatalogPriceRow[]): CatalogPriceRow[] =>
  [...rows].sort((a, b) => a.categorySortOrder - b.categorySortOrder || a.serviceSortOrder - b.serviceSortOrder);

/** "Disney+ Perfil" -> "Disney+ (Perfil)"; "Netflix" -> "Netflix" (sin cambios si no termina en "Perfil"). */
const formatFamilyHeader = (groupName: string): string =>
  groupName.endsWith(' Perfil') ? `${groupName.slice(0, -' Perfil'.length)} (Perfil)` : groupName;

/** Nombre de un plan dentro de una familia con nombres distintos entre sí, quitando el
 * prefijo del nombre de familia (ej. "Netflix Cuenta Completa Básico" -> "Cuenta Completa
 * Básico" bajo el encabezado "Netflix") y abreviando frases largas conocidas. */
const deriveVariantLabel = (serviceName: string, groupName: string): string => {
  let label = serviceName;
  if (label.toLowerCase().startsWith(groupName.toLowerCase())) {
    label = label.slice(groupName.length).trim();
  }
  if (!label) label = 'Perfil';
  return label.replace(/Cuenta Completa/i, 'Cta.');
};

const commonDurationLabel = (rows: CatalogPriceRow[]): string | null => {
  const [first, ...rest] = rows;
  return first && rest.every((row) => row.durationLabel === first.durationLabel) ? first.durationLabel : null;
};

const priceLine = (label: string, salePrice: number, exchangeRate: number): string =>
  `• ${label}: ${formatUsd(salePrice)} / ${formatBs(salePrice * exchangeRate)} `;

/** Bloque de una familia con 2+ planes: encabezado con emoji + nombre, y una línea por plan. */
const buildFamilyBlock = (groupName: string, groupRows: CatalogPriceRow[], exchangeRate: number): string => {
  const emoji = FAMILY_EMOJI[groupName] ?? DEFAULT_FAMILY_EMOJI;
  const sameName = groupRows.every((row) => row.serviceName === groupRows[0].serviceName);

  const lines = groupRows
    .map((row) => {
      const label = sameName
        ? row.durationLabel || row.serviceName
        : formatServiceLabel({ serviceName: deriveVariantLabel(row.serviceName, groupName), durationLabel: row.durationLabel });
      return priceLine(label, row.salePrice as number, exchangeRate);
    })
    .join('\n\n');

  return `${emoji} ${formatFamilyHeader(groupName)}\n${lines}`;
};

/** Bloque de los servicios "sueltos" de una categoría (sin otros planes en su familia),
 * agrupados bajo un encabezado compartido; la duración se indica una sola vez en el
 * encabezado si todos comparten la misma, o por línea si no. */
const buildOrphanBlock = (categoryName: string, orphanRows: CatalogPriceRow[], exchangeRate: number): string => {
  const bucket = ORPHAN_BUCKET[categoryName] ?? DEFAULT_ORPHAN_BUCKET;
  const sharedDuration = commonDurationLabel(orphanRows);
  const suffixParts = [bucket.itemNoun, sharedDuration].filter(Boolean);
  const header = suffixParts.length > 0 ? `${bucket.title} (${suffixParts.join(' ')})` : bucket.title;

  const lines = orphanRows
    .map((row) => {
      const label = sharedDuration ? row.serviceName.replace(/ Perfil$/, '') : formatServiceLabel(row);
      return priceLine(label, row.salePrice as number, exchangeRate);
    })
    .join('\n\n');

  return `${bucket.emoji} ${header}\n${lines}`;
};

const buildCategoryBlock = (categoryRows: CatalogPriceRow[], exchangeRate: number): string => {
  const groupNames = uniqueInOrder(categoryRows.map((row) => row.groupName));
  const orphans: CatalogPriceRow[] = [];
  const blocks: string[] = [];

  groupNames.forEach((groupName) => {
    const groupRows = categoryRows.filter((row) => row.groupName === groupName);
    if (groupRows.length > 1) {
      blocks.push(buildFamilyBlock(groupName, groupRows, exchangeRate));
    } else {
      orphans.push(groupRows[0]);
    }
  });

  if (orphans.length > 0) {
    blocks.push(buildOrphanBlock(categoryRows[0].categoryName, orphans, exchangeRate));
  }

  return blocks.join('\n\n');
};

/**
 * Arma el bloque de precios del mensaje de catálogo, con formato de secciones
 * temáticas (ej. "🍿 PANTALLAS & PLATAFORMAS", separadas por líneas divisorias),
 * y dentro de cada una, un encabezado con emoji por familia de producto (ej.
 * "🔴 Netflix" agrupando sus 4 planes). Los servicios sin compañeros de familia
 * se agrupan bajo un encabezado compartido (ej. "🟠 Otros Servicios"). Todo plan
 * siempre indica su duración. Los servicios sin precio de venta propio
 * configurado se omiten.
 */
export const buildPriceListBlock = (rows: CatalogPriceRow[], exchangeRate: number): string => {
  const priced = sortRows(rows).filter((row) => row.salePrice !== null);
  if (priced.length === 0) return '';

  const categoriesInOrder = uniqueInOrder(priced.map((row) => row.categoryName));
  const usedCategories = new Set<string>();

  const sectionBlocks: string[] = [];

  SECTIONS.forEach((section) => {
    const categories = section.categories.filter((name) => categoriesInOrder.includes(name));
    if (categories.length === 0) return;
    categories.forEach((name) => usedCategories.add(name));

    const content = categories
      .map((categoryName) => buildCategoryBlock(priced.filter((row) => row.categoryName === categoryName), exchangeRate))
      .join('\n\n');

    sectionBlocks.push(`${section.emoji} ${section.title}\n\n${content}`);
  });

  categoriesInOrder
    .filter((categoryName) => !usedCategories.has(categoryName))
    .forEach((categoryName) => {
      const content = buildCategoryBlock(priced.filter((row) => row.categoryName === categoryName), exchangeRate);
      sectionBlocks.push(`📦 ${categoryName.toUpperCase()}\n\n${content}`);
    });

  return `${TOP_DIVIDER}\n${sectionBlocks.join(`\n\n${SECTION_DIVIDER}\n`)}\n${TOP_DIVIDER}`;
};
