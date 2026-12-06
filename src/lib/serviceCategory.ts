type CatalogCategory = { id: string; name: string };

export function resolveServiceCategory(value: string, categories: readonly CatalogCategory[]): string {
  const key = value.trim().toLowerCase();
  return categories.find((category) => category.id === value)?.name
    ?? categories.find((category) => category.name.trim().toLowerCase() === key)?.name
    ?? value;
}
