# Ideas para incentivar a los resellers a vender más

Notas para pensar después, no implementado todavía.

## Plata en la cara (motivación directa)

- Reporte semanal/mensual automático (push o WhatsApp) con el resumen del reseller: cuánto vendió, cuánto ganó. Ver la plata que están haciendo motiva más que solo mirar el catálogo.
- Niveles de reseller (Bronce/Plata/Oro) según volumen histórico, visibles en su panel, que desbloquean mejor margen o soporte prioritario.

## Empuje competitivo

- Ranking mensual de top ventas con un premio simbólico (badge, descuento extra el mes siguiente). Ojo: puede desmotivar a los de bajo volumen si se muestra mal — conviene hacerlo opcional o mostrar solo el top 3.
- Metas personales tipo "vendé X este mes y el próximo tenés Y% extra de margen" — engancha sin exponer a nadie frente a otros.

## Herramientas de venta (aprovechando lo que ya existe)

- Kit de marketing más allá del mensaje de WhatsApp: flyers/imágenes editables por categoría (streaming/gaming) para compartir en estados o Instagram.
- Sugerencia de combos al armar la lista de precios — si vende Netflix + Disney+ por separado, ofrecerle armar un combo con mejor ticket promedio (el sistema de combos ya existe).

## No perder ventas por descuido

- Alertas push de "oportunidad": bajó el precio de un servicio, o hay stock alto de algo que no se está moviendo.
- Automatizar más los recordatorios de renovación a los clientes del reseller (ya existe la plantilla `notify_renewal`, pero si no la usan pierden ventas recurrentes sin darse cuenta).

## Crecimiento de la red

- Programa de referidos: comisión o bono por traer a otro reseller.

## Primera opción recomendada

Lo más directo con la infraestructura actual: agregar un indicador de **ganancia real** (cuánto ganaron este mes) al dashboard del reseller. Como siguiente paso con más gancho de crecimiento: **precios escalonados por volumen** (mientras más venden, mejor margen automático), reusando el sistema de precios por reseller que ya existe — requiere definir umbrales y revisar números para no regalar margen de más.
