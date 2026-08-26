# Pendientes de implementación — Vortex Streaming (Choppi)

> Generado el 2026-08-26 a partir de una auditoría completa del código (`src/`, `supabase/functions/`, `supabase/migrations/`) y la documentación de roadmap existente. No se encontraron rutas rotas, stubs vacíos ni botones "Coming soon" sin terminar en producción — lo pendiente es todo a nivel de features de roadmap aún no iniciadas, o deuda técnica puntual.

## Resumen ejecutivo

El código en producción está completo y funcional. Lo que falta es:
1. Automatización de flujos hoy manuales (entrega de credenciales, renovaciones, sincronización de órdenes).
2. Notificaciones por email (no existen — todo pasa por WhatsApp manual vía `wa.me`).
3. Limpieza de un endpoint deprecado.
4. Confirmar una nota de revisión pendiente en una función SQL.

---

## 1. Automatización de renovación de pagos (prioridad alta)

- **Qué falta:** proceso de renovación automática / pagos recurrentes. Hoy, incluso los pagos verificados automáticamente por Binance Pay requieren aprobación manual del admin para la entrega.
- **Evidencia:** comentario explícito en `supabase/functions/binance-pay-verify/index.ts:77-79` — *"El pago está verificado, pero la entrega sigue siendo MANUAL"*.
- **Roadmap relacionado:** Fase 5 de `documentation/MEJORAS_FUTURAS.md:167-190` (`renewalService.ts`, `processRecurringRenewals`) — no existe el archivo.

## 2. Notificaciones por email (prioridad alta)

- **Qué falta:** envío de email de credenciales al aprobar una compra, y recordatorios automáticos de vencimiento.
- **Evidencia:** no existe endpoint `/api/send-credentials-email` ni función `send-expiry-reminders`. No hay variables de entorno de ningún proveedor de email (SendGrid, Resend, etc.) en `.env`.
- **Roadmap relacionado:** Fase 3.1 y 3.2 de `documentation/MEJORAS_FUTURAS.md:63-115`.
- **Nota:** el estado `'pending'` en `src/components/services/CredentialService.tsx:108,168,264` ("Credenciales en preparación") depende de que el admin cargue las credenciales manualmente — este flujo seguirá siendo manual hasta implementar esto.

## 3. Webhook de sincronización orden → suscripción (prioridad media)

- **Qué falta:** función `sync-order-to-subscription` que cree automáticamente la suscripción al completarse una orden.
- **Evidencia:** no existe `supabase/functions/sync-order-to-subscription/`.
- **Roadmap relacionado:** Fase 2 de `documentation/MEJORAS_FUTURAS.md:1-62`.

## 4. Auditoría de cambios en suscripciones (prioridad baja/opcional)

- **Qué falta:** tabla `subscription_audit_log` y función `logSubscriptionChange()` para trazabilidad de cambios.
- **Roadmap relacionado:** Fase 6 de `documentation/MEJORAS_FUTURAS.md:192-230`.

## 5. Dashboard analítico avanzado (prioridad baja/opcional)

- **Qué falta:** componentes `SubscriptionMetrics.tsx` y `ExpiryChart.tsx` con métricas más ricas que las actuales.
- **Nota:** ya existe `SubscriptionKpiCards.tsx` en producción cubriendo lo básico.
- **Roadmap relacionado:** Fase 7 de `documentation/MEJORAS_FUTURAS.md:232-275`.

## 6. Conversión multi-moneda para renovaciones (prioridad baja/opcional)

- **Qué falta:** aplicar conversión de moneda también al calcular precios de renovación (`convertPriceForRenewal`), hoy solo existe para el precio de venta inicial (`useCurrencyConverter.ts`).
- **Roadmap relacionado:** Fase 8 de `documentation/MEJORAS_FUTURAS.md:277-298`.

## 7. Mejoras opcionales de la vista previa de admin (prioridad baja)

De `documentation/ADMIN_PREVIEW_FEATURE.md:143-149`, ninguna implementada:
- Botón "Ver Tienda" también en el Header (hoy solo está en el Sidebar).
- Badge "PREVIEW MODE" visible en productos en edición.
- Exportar a PDF la vista que ve el cliente.
- Historial de cambios de precios.
- Comparativa antes/después de una previsualización.

## 8. Deuda técnica / limpieza

- **Endpoint deprecado huérfano:** `supabase/functions/notify-expiration/index.ts` solo devuelve un 410 y ningún archivo de `src/` lo invoca. Candidato a eliminar del proyecto (y de `supabase/config.toml` si sigue registrado).
- **Revisión pendiente de confirmar:** `supabase/migrations/MIGRATIONS_HISTORY.md` (entrada 2026-08-28) menciona un ajuste en `get_combo_stock()` (preferir match exacto de nombre sobre suma de matches difusos) que fue "marcado en su momento para revisar antes de aplicar en producción". No hay una entrada posterior confirmando que esa revisión se cerró — vale la pena verificar si ya se validó.
- **Falta `.env.example`:** no existe un archivo de ejemplo de variables de entorno para nuevos colaboradores (el `.env` actual solo trae las variables de Supabase).

---

## Lo que NO está pendiente (para evitar retrabajo)

- No hay TODOs/FIXME/HACK literales en el código fuente (`src/`, `supabase/`).
- Todas las secciones del admin (`src/components/admin/*Section.tsx`) tienen su ruta registrada en `src/pages/AdminAccess.tsx` y viceversa — no hay rutas fantasma.
- La feature de combos "Destacado/Próximamente" está completa y funcional, no es un placeholder.
- Las Edge Functions de Binance Pay (`binance-pay-create`, `binance-pay-verify`, `binance-pay-webhook`) están completas, con rate limiting y validación.
- La exportación a Excel de suscripciones ya existe (`src/lib/subscriptionExcelExport.ts`), cubriendo en la práctica el pedido original de exportar a CSV (Fase 4 del roadmap).
