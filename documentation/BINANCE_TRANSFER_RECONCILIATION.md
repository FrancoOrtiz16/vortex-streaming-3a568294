# Conciliación de Binance Pay por Pay ID

## Configuración en Supabase

1. Aplica en orden las migraciones `20261203000000_binance_transfer_reconciliation.sql`, `20261203010000_binance_read_only_checkout.sql`, `20261203020000_cancel_binance_checkout.sql`, `20261203030000_binance_renewals_without_immediate_delivery.sql` y `20261203040000_binance_read_only_exact_window.sql`, después de las migraciones de entrega automática.
2. Configura `BINANCE_PAY_API_KEY`, `BINANCE_PAY_SECRET_KEY` y `BINANCE_PAY_RECEIVER_ID` en los secretos de Edge Functions. Usa una clave con permiso de lectura para la cuenta receptora. El valor de `BINANCE_PAY_RECEIVER_ID` debe tener entre 5 y 20 dígitos. Si el Pay ID estaba configurado en `BINANCE_TRANSFER_PAY_ID`, registra su valor en `BINANCE_PAY_RECEIVER_ID`. Si el Binance ID devuelto en el historial difiere del Pay ID, configura también `BINANCE_TRANSFER_RECEIVER_BINANCE_ID` con el ID de esa misma cuenta.
3. Despliega `binance-pay-history`, `binance-pay-create` y `binance-pay-verify`. El verificador solicita la región `sa-east-1` al gateway de Supabase mediante `x-region` cuando se ejecuta en EE. UU. o cuando la consulta directa devuelve HTTP 451. Si `BINANCE_PAY_REGION_RELAY_SECRET` está configurado con al menos 32 caracteres, el relay lo usa. En caso contrario, ambas funciones derivan un token exclusivo del relay a partir de la clave de servidor del proyecto. Comprueba la región efectiva y que Binance acepte su IP para esa cuenta.
4. Confirma la conectividad y la identificación del destinatario con una transferencia de prueba. Un HTTP 451, un error del relay o una página completa de historial mantienen la orden pendiente.

## Emparejamiento

El carrito consulta la orden cada cuatro segundos mientras la pestaña está activa y transcurren los cinco minutos disponibles para pagar. «Consultar pago» permite consultar después. La hora del movimiento debe quedar dentro de los cinco minutos de la reserva. El servidor permite volver a consultar el historial tras el vencimiento para detectar transferencias a tiempo que Binance publicó con retraso. Para cancelar, consulta el historial de Binance. Si llega una transferencia después de la cancelación y su timestamp coincide con la orden cancelada, otra orden del mismo monto y ventana requiere referencia antes de acreditarla.

El backend devuelve el destinatario, el monto, la expiración y el indicador de referencia en `readOnly`. La reserva guarda el Pay ID en `recipient_pay_id` y la expiración en `transfer_expires_at` de `binance_payments`. La conciliación compara los decimales en PostgreSQL y exige USDT, destinatario y ventana coincidentes. Guarda los identificadores consumidos de forma permanente. Si varias transferencias coinciden o una sola coincide con varias órdenes, solicita el Id. de orden de 18 dígitos o el ID interno de la transferencia. La confirmación invoca en la misma transacción al motor de entrega existente. Si falta stock, el pago queda confirmado con entrega pendiente y se puede reintentar sin duplicar la asignación.

Las renovaciones de suscripciones elegibles usan el mismo pago por Pay ID. La entrega inmediata configura las compras nuevas. Una renovación conserva el acceso asignado y suma el plazo comprado al vencimiento vigente, o a la fecha de renovación si ya venció. Si se liberó un perfil de inventario, el pago queda confirmado con entrega pendiente hasta que haya un perfil disponible.

[Historial oficial de Binance Pay](https://developers.binance.info/en/docs/catalog/investment-and-services-pay/api/rest-api/)
