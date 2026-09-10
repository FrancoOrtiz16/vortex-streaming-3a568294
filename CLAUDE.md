# Instrucciones del proyecto (vortex-streaming)

## Conectar todo lo que estaba conectado

Cuando un cambio toca datos, lógica o cálculos que también se usan (o
deberían usarse) en otro lugar del código, **no alcanza con arreglar el
lugar puntual donde se reportó el problema**. Antes de dar un cambio por
terminado:

1. Buscá si la misma lógica o el mismo dato está duplicado en otro hook,
   componente o función — por ejemplo, dos hooks que hacen fetch de la
   misma tabla con distinto `select`, o dos funciones que calculan lo
   mismo con reglas parecidas pero no idénticas.
2. Si lo encontrás, unificá el comportamiento en todos los lugares
   afectados dentro del mismo cambio. No dejes una versión arreglada y
   otra con el bug viejo esperando a que alguien lo reporte de nuevo desde
   otra pantalla.
3. Si unificar del todo es demasiado riesgoso para el alcance del pedido,
   como mínimo dejá explícito en la respuesta al usuario (no solo en
   comentarios del código) qué otros lugares comparten el mismo patrón y
   quedaron sin tocar, para que se pueda decidir a conciencia si hace
   falta un cambio aparte.

**Ejemplo real ya encontrado en este proyecto:** el widget "Ventas
recientes" (`useSalesData.ts`) y la pantalla de Suscripciones
(`useSubscriptionsAdminData.ts`) traen `provider_costs` por separado.
Uno pedía la columna `account_email` en su `select` y el otro no, así
que la misma clasificación de ganancia por cuenta compartida funcionaba
en una pantalla y en la otra no — el mismo dato, con dos fuentes
desincronizadas. Antes de cerrar un fix de este tipo, revisar si existen
más "fuentes de datos" o cálculos duplicados para el mismo concepto en
el resto del código.

## Ajustar de inmediato los triggers/políticas RLS que un cambio toca

Cuando un cambio agrega o modifica un flujo de checkout, una columna, un
descuento, o cualquier dato que un trigger de Postgres o una política RLS
de Supabase valida o recalcula, hay que revisar **en el mismo cambio** si
ese trigger/policy sigue siendo correcto — no alcanza con que el código
del frontend quede bien. Un trigger desactualizado rechaza pedidos
válidos o calcula montos mal en producción, sin que ningún test de este
repo lo detecte (viven fuera de él, ver el punto siguiente).

**Contexto crítico:** la mayoría de los triggers/funciones de Postgres de
este proyecto (`validate_order_total`, `enforce_subscription_price_on_insert`,
`enforce_gaming_topup_price`, políticas RLS, etc.) **no están versionados
como migraciones que se apliquen solas** — viven directo en la base de
producción, editados históricamente desde el SQL Editor de Supabase (ver
`supabase/migrations/MIGRATIONS_HISTORY.md`). Esto implica dos cosas:

1. No asumir que el contenido de un `.sql` viejo en este repo es lo que
   hoy corre en producción — ante la duda, pedirle al usuario que corra
   `select pg_get_functiondef(oid) from pg_proc where proname =
   '<nombre>'` en el SQL Editor y pegue el resultado, en vez de asumir.
2. Escribir el `.sql` corregido en `supabase/migrations/` (para dejarlo
   versionado) **no alcanza** — avisarle explícitamente al usuario y
   darle el bloque de SQL listo para pegar y correr manualmente en el SQL
   Editor de Supabase, porque el repo no lo aplica solo. Un fix que solo
   quedó commiteado pero nunca se corrió en la base real no arregló nada,
   y preview y producción comparten la misma base (no hay ambientes
   separados), así que un trigger roto pega en las dos por igual.

**Ejemplo real ya encontrado en este proyecto — bug del código
promocional (2026-09-08):** un cliente pagó con un código promocional
(20-30% de descuento) y el checkout tiró "Order error: El total del
pedido no coincide con los precios del catálogo". La causa: el trigger
`validate_order_total()` (corre en cada INSERT a `orders`) **no tenía
ninguna noción de códigos promocionales** — solo conocía el precio de
reseller y un descuento fijo del 10% "a partir de 2 unidades"
hardcodeado, así que cualquier total con 20-30% de descuento quedaba muy
por debajo de lo que el trigger toleraba y rechazaba la orden siempre,
aunque el total fuera correcto. El sistema de códigos promocionales se
había agregado en el frontend y en otros triggers hermanos
(`enforce_subscription_price_on_insert`, `enforce_gaming_topup_price`)
sin actualizar este trigger en particular — quedó una fuente de
validación de precio desincronizada del resto, el mismo patrón de
"Conectar todo lo que estaba conectado" de más arriba, aplicado a
triggers de base de datos en vez de hooks de React. De paso apareció un
segundo bug relacionado: dos de esos triggers usaban
`promo_codes.reward_percentage` (la recompensa del DUEÑO del código) como
si fuera el tope de descuento del CLIENTE que lo canjea — dos conceptos
distintos confundidos, que recortaban en silencio un descuento legítimo.

**Regla derivada:** antes de cerrar un cambio que toca
`orders`/`subscriptions`/`gaming_topup_orders`/`payment_history`/
`promo_codes` (o cualquier tabla con un trigger de validación de precio o
una política RLS), buscar explícitamente todos los triggers/RLS
relacionados a esa tabla y confirmar que siguen siendo correctos con el
cambio nuevo — no asumir que "si el frontend ya lo hace bien, alcanza".

## Subir la versión del Service Worker en el mismo commit que lo toca

Cualquier commit que modifique `public/sw.js` tiene que subir la
constante `VERSION` (arriba del todo del archivo) **en ese mismo commit**,
y decirlo explícitamente en el mensaje del commit (ej. "sube VERSION a
vortex-v4"). No hace falta para que el navegador detecte la actualización
— eso lo hace comparando el archivo byte a byte, sin importar el valor de
`VERSION` — pero sin el bump no hay forma de saber de un vistazo qué
versión del Service Worker está corriendo en producción en un momento
dado, ni de confirmar que un fix puntual ya está o no en la versión que
alguien tiene cargada.

**Ejemplo real ya encontrado en este proyecto (incidente 2026-09-10):**
tres commits seguidos (`1450ccd`, `72d11f3`, `f404d80`) modificaron
`public/sw.js` — agregaron timeout a los fetches de Supabase, extendieron
ese timeout a los métodos POST, y agregaron caché de catálogo con
fallback — sin subir `VERSION` ninguna de las tres veces. Quedó en
`vortex-v2` desde el 2026-09-01 (commit `4c0b018`) hasta que se detectó y
corrigió recién en un chequeo posterior, lo que hizo imposible auditar
"¿esta pestaña ya tiene el fix de timeout aplicado?" mirando solo la
constante.

**Regla derivada:** al terminar cualquier cambio en `public/sw.js`,
incrementar `VERSION` (`vortex-vN` → `vortex-vN+1`) como parte del mismo
diff, y mencionarlo en el mensaje de commit — nunca como un commit
separado ni "para después".
