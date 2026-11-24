/**
 * Nombre que ve el cliente para una categoría del catálogo.
 *
 * En la base la categoría sigue llamándose "Streaming" (filtros, admin,
 * pedidos y la navegación `?cat=Streaming` dependen de ese valor), pero en
 * la tienda pública se muestra como "Plataformas": ningún texto indexable
 * de la web dice "streaming" (ver src/plugins/seoPrerenderPlugin.ts).
 */
const DISPLAY_NAMES: Record<string, string> = {
  streaming: 'Plataformas',
};

export const categoryDisplayName = (name: string) =>
  DISPLAY_NAMES[name.trim().toLowerCase()] ?? name;
