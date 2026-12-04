# API de stock y costos para proveedores

En Supabase aplica `20261204020000_provider_stock_price_api.sql` y despliega la Edge Function `provider-stock-price-api`. La clave que autentica cada envío se genera en **Admin → Proveedores → Enlace → API de stock y costos**. Copia la URL y la clave cuando aparezca. En **Editar producto**, guarda el SKU exacto que utiliza el proveedor para cada producto.

El servidor del proveedor hace `POST` a la URL copiada con `Authorization: Bearer <clave>` y `Content-Type: application/json`. `observedAt` es la fecha en que el proveedor leyó esos datos, en formato ISO 8601 con zona horaria. El siguiente ejemplo usa la fecha actual.

```bash
observed_at=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
curl --fail-with-body --request POST "$VORTEX_PROVIDER_API_URL" \
  --header "Authorization: Bearer $VORTEX_PROVIDER_API_KEY" \
  --header 'Content-Type: application/json' \
  --data "{\"observedAt\":\"$observed_at\",\"products\":[{\"sku\":\"NETFLIX-30D\",\"stock\":8,\"price\":\"3.50\",\"currency\":\"USD\"}]}"
```

Cada solicitud admite entre 1 y 200 SKU únicos. `stock` es una cantidad entera mayor o igual a cero. `price` es el costo unitario de compra en USD, con hasta dos decimales. La unidad debe coincidir con la ficha vinculada, ya sea perfil o cuenta. Conserva el mismo `observedAt` al reintentar un envío y usa una fecha posterior al enviar datos nuevos de ese SKU.

La respuesta indica cuántos productos se aplicaron en `applied`, cuántos eran repetidos o antiguos en `staleOrDuplicate` y qué SKU falta vincular en `unmatchedSkus`. Un SKU ausente del envío conserva sus datos. Para informar que se agotó, envía `stock` igual a `0`.

Los datos se guardan en **Admin → Proveedores** como stock informado y costo interno. La entrega inmediata sigue utilizando los perfiles que Vortex tiene listos para asignar. El precio de venta se configura en el catálogo de Vortex.
