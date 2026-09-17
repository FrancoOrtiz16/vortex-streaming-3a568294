# Horario de atención configurable

## Qué se agrega

1. **Panel administrativo → Ajustes**: una tarjeta nueva "Horario de atención" con:
   - Interruptor para activar/desactivar el aviso.
   - Hora de apertura y hora de cierre (ej. 08:00 y 20:00), horario de Venezuela.
   - Botón Guardar, igual al resto de los ajustes.

2. **Aviso en la compra**: cuando el cliente abre el pago fuera del horario
   (o justo al llegar la hora de cierre), aparece un aviso amarillo arriba del
   resumen:
   > "Estamos fuera de nuestro horario de atención (8:00 AM – 8:00 PM).
   > Podés completar tu compra ahora mismo; la procesamos apenas volvamos,
   > lo más probable es que sea mañana."

   No bloquea nada: el botón de pagar sigue funcionando igual.
   El mismo aviso aparece también en el carrito, para que se entere antes.

## Detalles técnicos

- Claves nuevas en `app_settings`: `business_hours_enabled`, `business_hours_open`,
  `business_hours_close` (valores `"HH:MM"`). No hace falta migración: la tabla ya
  existe y usa `upsert` por `key`; las políticas actuales permiten lectura pública
  y escritura sólo de admin.
- Hook nuevo `src/hooks/useBusinessHours.ts`: lee las tres claves, se suscribe a
  `postgres_changes` de `app_settings` (canal ya usado por `CurrencyContext`),
  y expone `{ isOpen, isClosed, openLabel, closeLabel, enabled, loading }`.
- Cálculo de la hora actual en `America/Caracas` con `Intl.DateTimeFormat`, en la
  misma línea que `getVETDateParts` de `src/lib/trafficLightUtils.ts`; se agrega
  `getVETTimeMinutes()` ahí para no duplicar lógica de zona horaria. Soporta
  horarios que cruzan medianoche. "Justo a la hora de cierre" cuenta como cerrado
  (`minutos >= cierre`).
- Componente `src/components/shop/BusinessHoursNotice.tsx` reutilizado por
  `CheckoutDialog/index.tsx` y `CartPage.tsx`.
- Tarjeta de ajustes dentro de `src/components/admin/SettingsSection.tsx`,
  reutilizando `updateSetting`.
