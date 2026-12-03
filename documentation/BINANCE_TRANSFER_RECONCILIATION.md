# Conciliación de transferencias por Binance Pay ID

El flujo por Pay ID se habilita mediante la configuración del servidor. Usa la misma orden de pago para compras de streaming y renovaciones. El historial de Binance se consulta desde una tarea programada y el carrito consulta el estado de su orden.

## Configuración en Supabase

1. Aplica la migración `20261203000000_binance_transfer_reconciliation.sql`. Despliega `binance-pay-create`, `binance-pay-verify`, `binance-pay-webhook` y `binance-pay-reconcile`.
2. Configura los secretos de Edge Functions `BINANCE_TRANSFER_API_KEY`, `BINANCE_TRANSFER_API_SECRET`, `BINANCE_TRANSFER_PAY_ID`, `BINANCE_TRANSFER_RECEIVER_BINANCE_ID` y `BINANCE_TRANSFER_WORKER_SECRET`. La clave del historial debe pertenecer a la cuenta receptora y tener permiso de lectura. El Pay ID que ve el cliente y el Binance ID que devuelve el historial deben corresponder a esa misma cuenta.
3. En Vault, registra `binance_transfer_project_url` con la URL del proyecto Supabase y `binance_transfer_worker_secret` con el mismo secreto del trabajador. El job `binance-pay-reconcile` se ejecuta cada minuto mediante `pg_cron` y `pg_net`.
4. Verifica los logs de la Edge Function y confirma con una operación de prueba de un plan habilitado. Un HTTP 451 o un historial incompleto detiene la conciliación de esa ejecución. Ejecuta el trabajador desde infraestructura autorizada por Binance para esa cuenta.

## Emparejamiento

El plazo mostrado es de 15 minutos. El trabajador admite cinco minutos adicionales de gracia y deja otros cinco para que el movimiento aparezca antes de expirar una orden sin coincidencias. Una transferencia se aplica únicamente si el monto decimal, la moneda, el destinatario y la ventana corresponden a la orden. El registro de identificadores consumidos también incluye el histórico de pagos de comercio que tengan identificadores almacenados.

Si el historial no proporciona `orderId`, un movimiento inequívoco se confirma con `transactionId`. Los empates sin un `orderId` verificable quedan en revisión. Las recargas de gaming siguen su flujo actual de entrega.

[Historial oficial de Binance Pay](https://developers.binance.info/en/docs/catalog/investment-and-services-pay/api/rest-api/)
