# Conciliación de Binance Pay por Pay ID

## Configuración en Supabase

1. Aplica en orden las migraciones `20261203000000_binance_transfer_reconciliation.sql`, `20261203010000_binance_read_only_checkout.sql`, `20261203020000_cancel_binance_checkout.sql` y `20261203030000_binance_renewals_without_immediate_delivery.sql`, después de las migraciones de entrega automática.
2. Configura `BINANCE_PAY_API_KEY`, `BINANCE_PAY_SECRET_KEY` y `BINANCE_PAY_RECEIVER_ID` en los secretos de Edge Functions. Usa una clave con permiso de lectura para la cuenta receptora. Si el Binance ID devuelto en el historial difiere del Pay ID, configura también `BINANCE_TRANSFER_RECEIVER_BINANCE_ID`.
3. Despliega `binance-pay-create`, `binance-pay-verify` y `binance-pay-history`. El relay interno necesita `BINANCE_PAY_REGION_RELAY_SECRET`, un secreto aleatorio de al menos 32 caracteres. El verificador solicita la región `sa-east-1` al gateway de Supabase mediante `x-region` cuando se ejecuta en EE. UU. o cuando la consulta directa devuelve HTTP 451. El relay valida su secreto y consulta Binance una sola vez. Comprueba que el gateway ejecute el relay en la región solicitada y que Binance acepte su IP para esa cuenta antes de habilitar el método.
4. Confirma la conectividad y la identificación del destinatario con una transferencia de prueba. Un HTTP 451, un error del relay o una página completa de historial mantienen la orden pendiente.

## Emparejamiento

El carrito consulta la orden cada cuatro segundos mientras la pestaña está activa y transcurren los cinco minutos disponibles para pagar. «Consultar pago» permite consultar después. El servidor admite 30 segundos de tolerancia en el timestamp del movimiento. Para cancelar, consulta el historial de Binance. Si llega una transferencia después de la cancelación y su timestamp coincide con la orden cancelada, otra orden del mismo monto y ventana requiere referencia antes de acreditarla.

La conciliación compara los decimales en PostgreSQL y exige USDT, destinatario y ventana coincidentes. Guarda los identificadores consumidos de forma permanente. Si varias transferencias coinciden o una sola coincide con varias órdenes, solicita el Id. de orden de 18 dígitos o el ID interno de la transferencia. La confirmación invoca en la misma transacción al motor de entrega existente. Si falta stock, el pago queda confirmado con entrega pendiente y se puede reintentar sin duplicar la asignación.

Las renovaciones de suscripciones elegibles usan el mismo pago por Pay ID. La entrega inmediata configura las compras nuevas. Una renovación conserva el acceso asignado y suma el plazo comprado al vencimiento vigente, o a la fecha de renovación si ya venció. Si se liberó un perfil de inventario, el pago queda confirmado con entrega pendiente hasta que haya un perfil disponible.

[Historial oficial de Binance Pay](https://developers.binance.info/en/docs/catalog/investment-and-services-pay/api/rest-api/)
