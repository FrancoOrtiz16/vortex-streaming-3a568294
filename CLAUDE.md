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
