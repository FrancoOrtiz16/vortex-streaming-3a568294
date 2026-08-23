# Stock de Combos no reflejaba cambios en la configuración del combo

**Fecha**: 2026-08-29
**Estado**: Resuelto

## Reporte original

La pantalla "Stock de Combos" (admin) no reflejaba los cambios hechos en la
configuración de un combo: agregar o quitar un servicio incluido desde el
gestor de combos (dentro de Inventario) no se veía ahí, ni siquiera usando
el botón de refresco manual.

## Hipótesis descartada

Se investigó primero si el stock por servicio individual
(`provider_accounts`) estaba bien vinculado a los productos de Inventario.
Se descartó: ese vínculo ya estaba verificado y funcionando correctamente.
El problema estaba específicamente en la pantalla de combos.

## Causas reales encontradas

### 1. La pantalla solo cargaba los datos una vez

`src/components/admin/ComboStockSection.tsx` pedía los datos con `useEffect`
solo al montar el componente, sin ninguna suscripción a cambios. Cualquier
edición posterior (agregar/quitar un servicio del combo, cambiar stock)
quedaba invisible hasta tocar el botón de refresco manual.

**Fix**: se agregó un canal de Supabase Realtime suscripto a
`provider_accounts`, `combo_items` y `services`, que dispara un refetch
automático ante cualquier cambio en esas tablas.

### 2. Esas tablas no estaban en la publicación de Realtime

Aun con la suscripción agregada, no llegaba ningún evento: `combo_items` y
`provider_accounts` nunca se habían agregado a la publicación de Postgres
`supabase_realtime` (solo `services` lo estaba). Sin eso, Realtime no emite
ningún evento para esas tablas sin importar qué se suscriba del lado del
cliente.

**Fix** (aplicado directamente en la base de datos vía el editor SQL, no
requiere ningún archivo en el repo):

```sql
ALTER PUBLICATION supabase_realtime ADD TABLE public.combo_items;
ALTER PUBLICATION supabase_realtime ADD TABLE public.provider_accounts;
```

### 3. La causa real del síntoma reportado: `group_name` usado para identificar el componente

Al agregar un servicio nuevo a un combo (ej. "Perfil Extra") y revisar
"Stock de Combos", el componente aparecía con el nombre y el stock de OTRO
servicio (ej. "Netflix") en vez del suyo.

Las funciones `get_combo_stock()` y `get_combo_stock_breakdown()`
identificaban cada componente de un combo con
`coalesce(included.group_name, included.name)` en vez de con
`included.name`. `group_name` existe para agrupar variantes de un mismo
servicio en el catálogo público (ver `ProductGrid.tsx` / `ProductCard.tsx`)
— es una etiqueta de presentación para la tienda, no un identificador de
stock. Cuando un producto único (con su propio id y su propio stock en
`provider_accounts`) tiene un `group_name` que coincide con el de otro
servicio distinto — algo intencional y correcto para el catálogo público —
el combo terminaba mostrando y matcheando el stock de ese otro servicio.
`combo_items` ya guarda el `included_service_id` exacto, así que no había
ninguna razón para depender de `group_name` en vez del nombre propio del
servicio incluido.

**Fix** (aplicado directamente en la base de datos vía el editor SQL):
ambas funciones se reemplazaron para usar `included.name` en vez de
`coalesce(included.group_name, included.name)`, tanto para la etiqueta
mostrada como para el matcheo contra el stock. No se tocó `group_name` ni
la lógica del catálogo público — sigue agrupando variantes ahí sin cambios.

## Cambios que quedaron en el código de la app

- `src/components/admin/ComboStockSection.tsx`: agrega la suscripción de
  Supabase Realtime descripta en la causa 1.

Los cambios de las causas 2 y 3 son de base de datos (funciones SQL y
configuración de la publicación de Realtime) y ya se aplicaron directamente
en producción vía el editor SQL — no quedaron como un archivo de migración
pendiente de aplicar.
