/** Precio en USD con separador de miles ($1,234.00) — antes reimplementado
 * casi idéntico en ProductCard.tsx, GamingTopupGrid.tsx y
 * GamingTopupDialog.tsx. */
export const formatUsdPrice = (value: number): string =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Precio en USD simple, sin separador de miles ($1234.00) — el formato que
 * ya usan las tablas de precios de reseller del admin (montos chicos, no
 * hace falta separador). Antes reimplementado igual en
 * ResellerPricingSection.tsx y GamingResellerPricingSection.tsx. */
export const formatCurrency = (value: number): string => `$${value.toFixed(2)}`;
