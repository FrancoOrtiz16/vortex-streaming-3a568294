# Notificaciones detalladas para resellers

## Objetivo
Actualizar los avisos push para que cada reseller reciba un único mensaje claro cuando cambie su precio general de compra o la tasa del día.

## Cambios
- Revisar y conectar los guardados de precios generales de streaming y recargas gaming con el envío de avisos.
- Informar en cada aviso el producto, precio anterior y precio nuevo ajustado.
- Informar en el aviso de tasa el valor anterior, el nuevo y la diferencia en bolívares por dólar.
- Evitar avisos cuando el precio efectivo o la tasa no cambiaron.
- Mantener la validación administrativa y obtener nombres y tasa reales desde la base de datos.
- Desplegar la función actualizada y probar los formatos y respuestas.

## Detalles técnicos
- Reutilizar la comparación común de precios para streaming y gaming.
- Agrupar varios productos cambiados en un solo aviso por reseller, conservando el detalle.
- Mantener Web Push para que el aviso pueda llegar con la aplicación cerrada.
