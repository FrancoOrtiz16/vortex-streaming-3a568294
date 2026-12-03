# Historial de migraciones

Este documento reemplaza a los 83 archivos `.sql` que existían en esta
carpeta (2026-03-23 a 2026-08-28). El esquema real vive en la base de datos
de producción, administrada directamente vía el editor SQL de
Supabase/Lovable — estos archivos no se aplican automáticamente ni se usan
para reconstruir la base desde cero. Se conserva este resumen cronológico
como referencia de qué cambió y por qué, sin mantener el código SQL de cada
paso.

Varias entradas son migraciones "documentales": no cambian nada en
producción, solo registran en el repositorio un esquema, función o tabla
que ya existía en la base real pero que se había creado directamente desde
el editor SQL sin quedar versionada.

---

### 2026-03-23 — Migración fundacional
Crea el enum `app_role`, la tabla `user_roles` con la función `has_role()`
(evita recursión en RLS), `profiles` con el trigger `handle_new_user()` que
auto-crea el perfil al registrarse, `payment_methods`, `orders`, y el
trigger genérico `update_updated_at_column()`. Define las políticas RLS
base (usuario ve lo propio, admin ve/gestiona todo).

### 2026-03-23 — Tabla `subscriptions`
Crea `subscriptions` (user_id, service_name, status, last_renewal,
next_renewal) con RLS y trigger de `updated_at`.

### 2026-03-25 — Tabla `services`
Crea el catálogo `services` (precio, categoría, imagen, plan,
disponibilidad, orden) con RLS, se agrega a `supabase_realtime`, y añade
`expiry_date` a `orders`.

### 2026-03-26 — Storage de comprobantes
Crea el bucket público `receipts` para comprobantes de pago: cualquier
autenticado sube, cualquiera ve, solo admins borran.

### 2026-03-27 — Credenciales y `app_settings`
Añade `credential_email`/`credential_password` a `subscriptions`, y crea
`app_settings` (clave/valor) con la tasa de cambio inicial USD/VES (95.00).

### 2026-03-31 — `orden_prioridad`
Migración defensiva: agrega `orden_prioridad` a `products` si existe, o a
`services` si no — reflejaba incertidumbre sobre cuál tabla era la vigente.

### 2026-04-03 — `service_id` y `payment_history`
Añade `service_id` (FK a `services`) a `subscriptions` con backfill por
nombre; crea `payment_history` (montos, estado, comprobante, método).

### 2026-05-02 — Cifrado de credenciales
Crea `get_subscription_credentials()`/`set_subscription_credentials()` que
cifran/descifran con `pgp_sym_encrypt` usando `private.enc_key()` —
reemplaza el texto plano anterior.

### 2026-05-02 — Endurecimiento de permisos
Revoca el SELECT directo sobre columnas sensibles de `subscriptions` para
usuarios normales/anon, y restringe el EXECUTE de varias funciones
internas.

### 2026-05-05 — `user_id` nullable
Permite `user_id` nulo en `subscriptions` (clientes externos sin usuario) y
recrea las políticas de acceso.

### 2026-05-06 — `duration_days`
Agrega `duration_days` a `subscriptions`.

### 2026-05-06 — Notificaciones
Agrega `notified_at` a `subscriptions` y crea `notifications`. Nota: esa
tabla nunca llegó a crearse realmente en producción (migración fantasma,
según se documentó el 2026-07-12).

### 2026-05-13 — Teléfono en perfil
Agrega `phone` a `profiles` y refresca el caché de esquema de PostgREST.

### 2026-05-15 — Verificación automática
Trigger que marca `is_verified = true` al cargar un teléfono en el perfil.

### 2026-05-16 — Corrección de RLS en `subscriptions`
Unifica las políticas de las cuatro operaciones bajo "es el propio usuario
o es admin" (las políticas previas no estaban versionadas en el repo).

### 2026-05-17 — Realtime de perfiles y pagos
Agrega `profiles` y `payment_history` a `supabase_realtime`.

### 2026-06-01 — Políticas de compra y `payment_history`
Exige `auth.uid() = user_id` en INSERT/UPDATE de `subscriptions`; quita el
constraint único que impedía comprar el mismo servicio dos veces; agrega
`verificado` a `profiles` y una redeclaración de `payment_history`.

### 2026-06-01 — Realtime de `app_settings`
`REPLICA IDENTITY FULL` y alta en `supabase_realtime` para `app_settings`.

### 2026-06-07 / 2026-06-09 — Duración y comprobantes
`duration_days` en `services`; `receipt_url` en `subscriptions` con índice
para el panel admin.

### 2026-06-19 — Reseteo de contraseña
Función admin `reset_user_password()` sobre `auth.users`.

### 2026-06-20 — Stock de proveedor (v1)
Agrega `total_profiles` a `provider_accounts` y crea la vista
`provider_stock` (versión inicial, luego reemplazada varias veces).

### 2026-07-08 — Reparto de contraseña
`resync_provider_password()`: re-cifra y propaga la contraseña de una
cuenta proveedor a las suscripciones vinculadas por email.

### 2026-07-12 — Documentación de discrepancias
No cambia nada funcional; deja constancia de 4 diferencias entre lo que
decían migraciones anteriores y lo que realmente había en producción
(comparación de emails, tabla `notifications` fantasma, CHECK inexistente
en `payment_history`, clave de cifrado real vs. la documentada).

### 2026-07-14 — Reseñas con nombre de servicio
`get_public_reviews()` incluye `service_name` vía join.

### 2026-08-02 — Hardening de seguridad
Refuerza `reset_user_password`/`delete_user_by_id`; revoca EXECUTE público
de varias funciones de stock/ventas; restringe `app_settings` a una
whitelist de claves públicas para no-admins.

### 2026-08-03 — Modo mantenimiento
`is_maintenance_mode()` y la clave `maintenance_mode` en `app_settings`.

### 2026-08-04 — Validación de montos
Trigger `validate_payment_amount()`: valida server-side que el pago
coincida (5% de tolerancia) con el precio de catálogo.

### 2026-08-05 — Renovación y costos de proveedor
`renewal_requested_at` en `subscriptions`; trigger que fuerza `owner_id` en
`provider_costs`.

### 2026-08-07 — Resellers y combos (lote grande)
Precios por defecto de reseller (`reseller_price_defaults`), flags
`is_featured`/`is_upcoming` en `services`, pagos Binance
(`binance_payments`), `reseller_sale_price` en `subscriptions`, plantillas
de WhatsApp por reseller, corrección de RLS que bloqueaba lectura de
resellers, y corrección de `get_active_profile_counts_by_email()` (nunca
matcheaba porque comparaba texto plano contra email cifrado).

### 2026-08-08 — Gaming y correcciones de stock (lote grande)
`get_provider_stock()` como función (reemplaza la vista);
corrección de la vista `provider_stock` (rompía con emails legacy sin
cifrar); renombre de categoría `gaming` → `gaming_subscription`; creación
completa del sistema de recargas gaming (`gaming_products`,
`gaming_topup_orders`, `gaming_provider_costs`, `gaming_reseller_prices`,
`gaming_reseller_price_defaults`); vínculo de `payment_history` con pedidos
gaming; identificadores flexibles (Player ID/email) por juego.

### 2026-08-09 — Multi-tenant y protecciones
Elimina la vista `provider_stock` definitivamente; trigger que impide que
un usuario no-admin modifique campos sensibles de su propia suscripción;
mecanismo multi-tenant (`current_tenant_owner()`/`enforce_tenant_owner()`)
aplicado a `orders`, `profiles`, `subscriptions` y precios de reseller.

### 2026-08-10 — Dos correcciones de bugs de producción
Restaura la lectura pública de `app_settings` (se había roto el registro
por dejar sin política a `anon`); agrega `owner_id` a `provider_costs` (el
trigger de `20260805` asumía una columna que nunca se creó).

### 2026-08-11 — Push y orden de gaming
Extensión `pg_net` y `push_subscriptions`; `gaming_products.sort_order`
pasa a numérico para permitir posiciones intermedias.

### 2026-08-13 — Combos en el conteo de stock
`get_provider_stock()` no contaba perfiles usados dentro de combos,
sobreestimando disponibilidad.

### 2026-08-15 — Proveedores, analítica y validación de pedidos
Tabla maestra `providers` con propagación en cascada a `provider_costs`;
`page_events`/`cart_snapshots` y la vista `abandoned_carts_view`
(corregida el mismo día para excluir admins); corrección de
`validate_order_total()` (tomaba una fila arbitraria de `services` e
ignoraba la duración del plan, rechazando pedidos válidos).

### 2026-08-16 — Dos correcciones de permisos/descifrado
`app_settings` devolvía 401 para `anon` en vez de filtrar filas (se separó
en dos políticas); `get_subscriptions_credentials_batch()` abortaba el lote
completo ante un solo email legacy sin cifrar.

### 2026-08-17 — `service_id` en `providers`
La migración del 2026-08-15 no creó la columna porque la tabla ya existía
(`CREATE TABLE IF NOT EXISTS` no-op) y el frontend ya la asumía (error 400).

### 2026-08-18 — Precios de reseller y descuento
`reseller_catalog_prices`; clave `discount_enabled` en `app_settings`.

### 2026-08-19 — Combos, precio de reseller y ganancia real
Mismo fix de conteo de combos que el 2026-08-13 pero para
`get_active_profile_counts_by_email()`; corrección de un trigger que
revertía `reseller_sale_price` en cada guardado; `get_combo_stock()` (stock
de combos vía matching difuso de nombre contra `get_public_stock()`,
mínimo entre componentes); `get_active_profile_revenue_by_email()` (ganancia
real según el pago aprobado más reciente).

### 2026-08-20 / 2026-08-21 — Documentación de tablas no versionadas
Re-declaran `provider_accounts`, `combo_subscription_items` y `combo_items`
(con sus funciones de credenciales) tal como ya existían en producción sin
haber quedado nunca en el historial de migraciones.

### 2026-08-22 — Cifrado de `provider_accounts`
Cifra `credential_email`/`credential_password` (antes en texto plano);
crea `get_provider_accounts_decrypted()` y `upsert_provider_account()` como
RPCs para que el frontend deje de tocar la tabla directamente.

### 2026-08-23 — Desglose de stock de combos
`get_combo_stock_breakdown()`: una fila por componente de combo, para
identificar el cuello de botella.

### 2026-08-24 — Tres correcciones de sobreventa
`get_public_stock()` no contaba uso por combos ni ventas pendientes sin
credencial asignada; la comparación de emails no normalizaba
mayúsculas/espacios; tras cifrar `provider_accounts` el 2026-08-22, la
función quedó sin desencriptar antes de comparar (0 usos detectados).
También se agrega `requested_email` a `subscriptions`.

### 2026-08-25 — `force_available`
Override manual para marcar un servicio como disponible aunque el cupo
calculado esté en 0; se corrige un fallo de la primera versión (Postgres no
permite cambiar columnas de un `RETURNS TABLE` con `CREATE OR REPLACE`).

### 2026-08-26 — `requires_email` explícito
Reemplaza la heurística de adivinar por nombre/`account_type` si el
checkout debe pedir correo.

### 2026-08-27 — Vínculo estructural proveedor-suscripción
FK real `provider_account_id` en `subscriptions`/`combo_subscription_items`
(con backfill), y reescritura de las funciones de stock para contar uso por
esa FK en vez de comparar emails como texto.

### 2026-08-28 — Documentación de cifrado, rate limiting y ajuste de combos
Documenta el esquema `private`/`enc_key()` (no versionado); crea
`check_and_increment_rate_limit()`; ajusta `get_combo_stock()` para
preferir un match exacto de nombre sobre la suma de matches difusos
(marcada en su momento para revisar antes de aplicar en producción).

### 2026-08-29 — `product_name` en `providers`
El proveedor vende sus propios productos, que no necesariamente
corresponden a un servicio del catálogo propio. Se agrega `product_name`
(texto libre, NOT NULL con backfill desde el servicio vinculado o el
nombre del proveedor) y `service_id` pasa a ser puramente informativo
(opcional, solo para heredar duración/tipo de cuenta cuando sí aplica).

### 2026-08-25 — Color de producto/combo en `services`
Agrega `color` (hex, nullable, aplica a cualquier producto) y
`secondary_color` (hex, nullable, solo se usa cuando el producto es un
combo) a `services`, editables desde el formulario de inventario. Si
`color` es null se mantiene el estilo automático por nombre que ya existía
en `serviceStyles.ts`/`getServiceLogo()`; si el combo define ambos colores
se combinan en un degradado diagonal tanto en la tienda como en el ícono
del admin.

### 2026-08-28 — Códigos promocionales/referidos
Crea `promo_codes` (código, dueño, % de recompensa, usos máx/actuales,
activo) y `promo_code_redemptions` (un canje por código+cliente, con
`unique(promo_code_id, customer_user_id)` que impone "una vez por cliente").
Agrega `pending_discount_percentage`/`pending_discount_updated_at` a
`profiles` (saldo acumulado del dueño de un código). Agrega columnas de
auditoría (`promo_code_id`, `discount_percentage`, y en `orders`/
`payment_history` también `owner_credit_consumed_percentage`) a `orders`,
`payment_history`, `gaming_topup_orders` y `subscriptions`. Agrega el ajuste
`promo_max_accumulated_percentage` a `app_settings` (tope del saldo
acumulable, default 50). Toda la mutación pasa por tres funciones
`SECURITY DEFINER`: `preview_promo_code()` (solo lectura, valida sin gastar
usos), `redeem_promo_code()` (atómica: incrementa usos, registra el canje y
acredita al dueño respetando el tope) y `consume_pending_discount()` (lee y
resetea a 0 el saldo del dueño). El SQL completo vive en
`supabase/promo_codes_setup.sql` para correr manualmente en el editor SQL de
Supabase — no se aplica solo.

### 2026-08-31 — Categoría Gift Card en gaming (pendiente de aplicar)
Agrega `category` (`text not null default 'topup'`) a `gaming_products`,
para marcar por producto si es una recarga normal o una gift card —
editable desde el catálogo gaming en el admin. Agrega `category` (mismo
default, snapshot al momento de la compra, igual que `product_name`/
`unit_price`) y `gift_card_data` (`text`, nullable) a `gaming_topup_orders`,
para guardar el código/dato de la gift card cargado por el admin al marcar
el pedido como entregado. SQL:

```sql
alter table public.gaming_products
  add column category text not null default 'topup';

alter table public.gaming_topup_orders
  add column category text not null default 'topup',
  add column gift_card_data text;
```

### 2026-09-01 — `resync_provider_password()` también reparte a combos
La función (botón "Repartir contraseña ahora" en Stock) solo actualizaba
`subscriptions.credential_password` de las suscripciones ligadas a la
cuenta de proveedor por `provider_account_id` — un combo no guarda su
credencial ahí, cada servicio incluido tiene la suya en
`combo_subscription_items`, así que esos ítems quedaban con la contraseña
vieja sin ningún aviso. Se agrega un segundo `UPDATE` a
`combo_subscription_items` (mismo criterio: `provider_account_id` del
ítem + estado de la suscripción real vía `subscription_id`), sumando su
conteo al valor de retorno. `combo_subscription_items.credential_password`
ya se guarda encriptada con el mismo esquema (`pgp_sym_encrypt` +
`encode(..., 'base64')`) que `subscriptions.credential_password` —
verificado antes de escribir el fix. SQL (reemplaza la función existente,
corrido a mano en el editor SQL de Supabase):

```sql
CREATE OR REPLACE FUNCTION public.resync_provider_password(p_account_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
  _password text;
  _affected integer;
  _combo_affected integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;

  SELECT credential_password INTO _password FROM provider_accounts WHERE id = p_account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cuenta de proveedor no encontrada'; END IF;

  _password := public._try_decrypt_legacy(_password, _enc_key);
  IF _password IS NULL OR _password = '' THEN RAISE EXCEPTION 'La cuenta no tiene contraseña guardada'; END IF;

  UPDATE subscriptions
  SET credential_password = encode(pgp_sym_encrypt(_password, _enc_key), 'base64'),
      updated_at = NOW()
  WHERE provider_account_id = p_account_id
    AND status NOT IN ('cancelled', 'expired', 'rejected');
  GET DIAGNOSTICS _affected = ROW_COUNT;

  UPDATE combo_subscription_items ci
  SET credential_password = encode(pgp_sym_encrypt(_password, _enc_key), 'base64')
  FROM subscriptions s
  WHERE ci.subscription_id = s.id
    AND ci.provider_account_id = p_account_id
    AND s.status NOT IN ('cancelled', 'expired', 'rejected');
  GET DIAGNOSTICS _combo_affected = ROW_COUNT;

  RETURN _affected + _combo_affected;
END;
$function$;
```

### 2026-09-01 — Teléfono de contacto por proveedor (pendiente de aplicar)
Agrega `contact_phone` (`text`, nullable) a `providers`, editable desde
Proveedores (admin) — dato interno del admin, nunca se muestra fuera de
esa sección. Al guardarlo en un producto se replica en el resto de
productos del mismo proveedor (`providers.name`), igual patrón que la
sincronización de datos requeridos entre denominaciones de un mismo juego
gaming. SQL:

```sql
alter table public.providers add column contact_phone text;
```

### 2026-09-01 — Vínculo madre/perfil extra en Stock (pendiente de aplicar)
Agrega `parent_account_id` (uuid, FK a `provider_accounts.id`, nullable)
a `provider_accounts`, para registrar que una cuenta de tipo "perfil
extra" (ej. "Netflix Perfil") vive dentro de una cuenta completa real
(ej. "Netflix Completa Premium"). Es solo trazabilidad: no cambia cómo
`get_provider_stock()` calcula perfiles usados/disponibles de ninguna de
las dos cuentas — cada una sigue con su propio `total_profiles`. Editable
desde Stock (admin), se ve como "↳ Vinculado a: {servicio — correo}"
debajo del servicio en la tabla/tarjetas. SQL:

```sql
alter table public.provider_accounts
  add column parent_account_id uuid references public.provider_accounts(id) on delete set null;
```

### 2026-09-01 — Servicios "no renovables" (pendiente de aplicar)
Agrega `is_renewable` (`boolean not null default true`) a `services`.
Editable desde Inventario (admin) como un toggle Renovable/No renovable.
Cuando un producto marcado como no renovable se intenta comprar, la
tienda (`ProductCard.tsx`) pausa el flujo con un modal de consentimiento
que el cliente debe marcar explícitamente antes de continuar, aclarando
que el servicio se garantiza solo durante el tiempo contratado y que no
podrá renovarse al vencer. SQL:

```sql
alter table public.services add column is_renewable boolean not null default true;
```

### 2026-09-01 — Cupo real de perfil extra en cuenta madre (pendiente de aplicar)
Corrige la entrada anterior ("Vínculo madre/perfil extra en Stock"): `parent_account_id`
deja de ser solo trazabilidad y pasa a afectar el cálculo real de cupos. Cuando el cupo
propio de una cuenta se agota, se usan automáticamente los cupos extra de su cuenta
madre vinculada, con un tope fijo de +2 cupos por cuenta madre — sin tabla nueva,
reutilizando la FK `provider_account_id` que ya cuenta uso en `subscriptions`/
`combo_subscription_items`.

Primer intento (revertido): separaba, dentro de la cuenta madre, su cupo propio del
cupo extra usando `services.account_type` ("perfil"/"pantalla") para no mezclarlos.
Se abandonó porque en la práctica la cuenta madre puede ser del mismo tipo que la
cuenta hija (ej. una cuenta "Netflix Perfil" actuando de madre de otra cuenta "Netflix
Perfil"/"Perfil Extra") — ahí la heurística por tipo clasificaba mal los cupos propios
de la madre como si fueran cupo extra, arrastrando el número real hacia abajo.

Versión aplicada: no separa por tipo en absoluto. Cada cuenta que sea madre de alguna
otra (referenciada por su `parent_account_id`) simplemente suma +2 a su propio
`total_profiles` antes de contar uso — el conteo de uso (`profiles_used`) sigue siendo
la cuenta simple de suscripciones/ítems de combo con `provider_account_id` apuntando a
ella, sin distinguir de dónde vino cada una. SQL completo:

```sql
CREATE OR REPLACE FUNCTION public.get_provider_stock()
RETURNS TABLE(
  id uuid,
  service_name text,
  credential_email text,
  total_profiles integer,
  is_active boolean,
  expiry_date date,
  force_available boolean,
  parent_account_id uuid,
  profiles_used bigint,
  profiles_available bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
WITH decrypted_accounts AS (
  SELECT pa.id, pa.service_name,
         public._try_decrypt_legacy(pa.credential_email, private.enc_key()) AS credential_email,
         pa.total_profiles, pa.is_active, pa.expiry_date, pa.force_available,
         pa.parent_account_id
  FROM public.provider_accounts pa
),
is_madre AS (
  SELECT DISTINCT parent_account_id AS id
  FROM public.provider_accounts
  WHERE parent_account_id IS NOT NULL
),
effective_capacity AS (
  SELECT da.id,
         da.total_profiles + CASE WHEN da.id IN (SELECT id FROM is_madre) AND da.is_active THEN 2 ELSE 0 END AS capacity
  FROM decrypted_accounts da
)
SELECT
  da.id,
  da.service_name,
  da.credential_email,
  da.total_profiles,
  da.is_active,
  da.expiry_date,
  da.force_available,
  da.parent_account_id,
  (
    count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
    count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected'))
  ) AS profiles_used,
  CASE
    WHEN da.force_available THEN
      greatest(
        ec.capacity - (
          count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
          count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected'))
        ), 1
      )
    ELSE
      ec.capacity - (
        count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
        count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected'))
      )
  END AS profiles_available
FROM decrypted_accounts da
JOIN effective_capacity ec ON ec.id = da.id
LEFT JOIN public.subscriptions s ON s.provider_account_id = da.id
LEFT JOIN public.combo_subscription_items ci ON ci.provider_account_id = da.id
LEFT JOIN public.subscriptions cs ON cs.id = ci.subscription_id
WHERE public.has_role(auth.uid(), 'admin')
GROUP BY da.id, da.service_name, da.credential_email, da.total_profiles, da.is_active,
         da.expiry_date, da.force_available, da.parent_account_id, ec.capacity;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_stock()
RETURNS TABLE(service_name text, profiles_available bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
WITH is_madre AS (
  SELECT DISTINCT parent_account_id AS id
  FROM public.provider_accounts
  WHERE parent_account_id IS NOT NULL
),
capacity AS (
  SELECT pa.id, pa.service_name,
         pa.total_profiles + CASE WHEN pa.id IN (SELECT id FROM is_madre) THEN 2 ELSE 0 END AS total_profiles,
         pa.force_available
  FROM public.provider_accounts pa
  WHERE pa.is_active = true
),
individual_usage AS (
  SELECT c.id, count(s.id) AS used
  FROM capacity c
  LEFT JOIN public.subscriptions s ON s.provider_account_id = c.id AND s.status NOT IN ('cancelled', 'expired', 'rejected')
  GROUP BY c.id
),
combo_usage AS (
  SELECT c.id, count(m.id) AS used
  FROM capacity c
  LEFT JOIN (
    SELECT ci.id, ci.provider_account_id
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected') AND ci.provider_account_id IS NOT NULL
  ) m ON m.provider_account_id = c.id
  GROUP BY c.id
),
by_name AS (
  SELECT
    c.service_name,
    sum(c.total_profiles) AS total_profiles,
    sum(coalesce(iu.used, 0)) AS individual_used,
    sum(coalesce(cu.used, 0)) AS combo_used,
    bool_or(c.force_available) AS force_available
  FROM capacity c
  LEFT JOIN individual_usage iu ON iu.id = c.id
  LEFT JOIN combo_usage cu ON cu.id = c.id
  GROUP BY c.service_name
),
pending_individual AS (
  SELECT s.service_name, count(*) AS pending_count
  FROM public.subscriptions s
  LEFT JOIN public.services sv ON sv.id = s.service_id
  WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
    AND s.credential_email IS NULL
    AND (
      sv.account_type IS NULL
      OR lower(sv.account_type) LIKE '%perfil%'
      OR lower(sv.account_type) LIKE '%pantalla%'
    )
  GROUP BY s.service_name
),
pending_combo AS (
  SELECT ci.service_name, count(*) AS pending_count
  FROM public.combo_subscription_items ci
  JOIN public.subscriptions cs ON cs.id = ci.subscription_id
  LEFT JOIN public.services sv ON sv.id = ci.service_id
  WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')
    AND ci.credential_email IS NULL
    AND (
      sv.account_type IS NULL
      OR lower(sv.account_type) LIKE '%perfil%'
      OR lower(sv.account_type) LIKE '%pantalla%'
    )
  GROUP BY ci.service_name
),
pending_by_name AS (
  SELECT service_name, sum(pending_count) AS pending_count
  FROM (
    SELECT * FROM pending_individual
    UNION ALL
    SELECT * FROM pending_combo
  ) p
  GROUP BY service_name
)
SELECT
  bn.service_name,
  CASE
    WHEN bn.force_available THEN
      greatest(bn.total_profiles - bn.individual_used - bn.combo_used - coalesce(pn.pending_count, 0), 1)
    ELSE
      bn.total_profiles - bn.individual_used - bn.combo_used - coalesce(pn.pending_count, 0)
  END AS profiles_available
FROM by_name bn
LEFT JOIN pending_by_name pn ON lower(btrim(pn.service_name)) = lower(btrim(bn.service_name));
$function$;
```

### 2026-09-01 — Cupo extra de perfil como correos, no como cuenta vinculada (pendiente de aplicar)
Reemplaza el mecanismo de las dos entradas anteriores ("Vínculo madre/perfil
extra en Stock" y "Cupo real de perfil extra en cuenta madre"), que modelaban
el cupo extra vinculando una `provider_accounts` hija a una madre por
`parent_account_id`. En la práctica esto no calzaba con cómo se usa
realmente: el cupo extra de perfil no es "otra cuenta completa" — es
simplemente el correo de un cliente puntual que el dueño de la cuenta invita
como miembro extra. Se simplifica a 2 campos de correo editables
directamente en la propia cuenta: `offers_extra_profile_slots` (boolean,
si esta cuenta ofrece el cupo extra) y `extra_profile_email_1`/
`extra_profile_email_2` (el correo del cliente que ocupa cada cupo, o null si
está libre). `parent_account_id` queda sin usar (no se borra la columna,
pero ya no participa del cálculo de stock).

Los 2 cupos se llenan de dos formas: a mano desde Stock (editando la cuenta,
escribiendo el correo directo en el campo), o automáticamente desde
`EditSubscriptionModal` — cuando el admin asigna esta cuenta a una
suscripción (o a un ítem de combo) y el cupo propio (`total_profiles`) de la
cuenta ya está lleno, se guarda solo el correo que pidió el cliente en el
checkout (`requested_email`) en el primer cupo extra libre. El uso ya cuenta
tanto suscripciones sueltas como ítems de combo, sin distinción.

```sql
alter table public.provider_accounts
  add column if not exists offers_extra_profile_slots boolean not null default false,
  add column if not exists extra_profile_email_1 text,
  add column if not exists extra_profile_email_2 text;

DROP FUNCTION public.get_provider_stock();

CREATE FUNCTION public.get_provider_stock()
RETURNS TABLE(
  id uuid,
  service_name text,
  credential_email text,
  total_profiles integer,
  is_active boolean,
  expiry_date date,
  force_available boolean,
  offers_extra_profile_slots boolean,
  extra_profile_email_1 text,
  extra_profile_email_2 text,
  profiles_used bigint,
  profiles_available bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
WITH decrypted_accounts AS (
  SELECT pa.id, pa.service_name,
         public._try_decrypt_legacy(pa.credential_email, private.enc_key()) AS credential_email,
         pa.total_profiles, pa.is_active, pa.expiry_date, pa.force_available,
         pa.offers_extra_profile_slots, pa.extra_profile_email_1, pa.extra_profile_email_2
  FROM public.provider_accounts pa
),
effective AS (
  SELECT da.id,
         da.total_profiles + CASE WHEN da.offers_extra_profile_slots THEN 2 ELSE 0 END AS capacity,
         (CASE WHEN da.offers_extra_profile_slots AND nullif(btrim(da.extra_profile_email_1), '') IS NOT NULL THEN 1 ELSE 0 END +
          CASE WHEN da.offers_extra_profile_slots AND nullif(btrim(da.extra_profile_email_2), '') IS NOT NULL THEN 1 ELSE 0 END) AS extra_used
  FROM decrypted_accounts da
)
SELECT
  da.id, da.service_name, da.credential_email, da.total_profiles, da.is_active, da.expiry_date, da.force_available,
  da.offers_extra_profile_slots, da.extra_profile_email_1, da.extra_profile_email_2,
  (
    count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
    count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')) +
    e.extra_used
  ) AS profiles_used,
  CASE
    WHEN da.force_available THEN
      greatest(
        e.capacity - (
          count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
          count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')) +
          e.extra_used
        ), 1
      )
    ELSE
      e.capacity - (
        count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
        count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')) +
        e.extra_used
      )
  END AS profiles_available
FROM decrypted_accounts da
JOIN effective e ON e.id = da.id
LEFT JOIN public.subscriptions s ON s.provider_account_id = da.id
LEFT JOIN public.combo_subscription_items ci ON ci.provider_account_id = da.id
LEFT JOIN public.subscriptions cs ON cs.id = ci.subscription_id
WHERE public.has_role(auth.uid(), 'admin')
GROUP BY da.id, da.service_name, da.credential_email, da.total_profiles, da.is_active, da.expiry_date,
         da.force_available, da.offers_extra_profile_slots, da.extra_profile_email_1, da.extra_profile_email_2,
         e.capacity, e.extra_used;
$function$;

GRANT EXECUTE ON FUNCTION public.get_provider_stock() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_stock()
RETURNS TABLE(service_name text, profiles_available bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
WITH capacity AS (
  SELECT pa.id, pa.service_name,
         pa.total_profiles + CASE WHEN pa.offers_extra_profile_slots THEN 2 ELSE 0 END AS total_profiles,
         pa.force_available,
         (CASE WHEN pa.offers_extra_profile_slots AND nullif(btrim(pa.extra_profile_email_1), '') IS NOT NULL THEN 1 ELSE 0 END +
          CASE WHEN pa.offers_extra_profile_slots AND nullif(btrim(pa.extra_profile_email_2), '') IS NOT NULL THEN 1 ELSE 0 END) AS extra_used
  FROM public.provider_accounts pa
  WHERE pa.is_active = true
),
individual_usage AS (
  SELECT c.id, count(s.id) AS used
  FROM capacity c
  LEFT JOIN public.subscriptions s ON s.provider_account_id = c.id AND s.status NOT IN ('cancelled', 'expired', 'rejected')
  GROUP BY c.id
),
combo_usage AS (
  SELECT c.id, count(m.id) AS used
  FROM capacity c
  LEFT JOIN (
    SELECT ci.id, ci.provider_account_id
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected') AND ci.provider_account_id IS NOT NULL
  ) m ON m.provider_account_id = c.id
  GROUP BY c.id
),
by_name AS (
  SELECT
    c.service_name,
    sum(c.total_profiles) AS total_profiles,
    sum(coalesce(iu.used, 0)) AS individual_used,
    sum(coalesce(cu.used, 0)) AS combo_used,
    sum(c.extra_used) AS extra_used,
    bool_or(c.force_available) AS force_available
  FROM capacity c
  LEFT JOIN individual_usage iu ON iu.id = c.id
  LEFT JOIN combo_usage cu ON cu.id = c.id
  GROUP BY c.service_name
),
pending_individual AS (
  SELECT s.service_name, count(*) AS pending_count
  FROM public.subscriptions s
  LEFT JOIN public.services sv ON sv.id = s.service_id
  WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
    AND s.credential_email IS NULL
    AND (
      sv.account_type IS NULL
      OR lower(sv.account_type) LIKE '%perfil%'
      OR lower(sv.account_type) LIKE '%pantalla%'
    )
  GROUP BY s.service_name
),
pending_combo AS (
  SELECT ci.service_name, count(*) AS pending_count
  FROM public.combo_subscription_items ci
  JOIN public.subscriptions cs ON cs.id = ci.subscription_id
  LEFT JOIN public.services sv ON sv.id = ci.service_id
  WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')
    AND ci.credential_email IS NULL
    AND (
      sv.account_type IS NULL
      OR lower(sv.account_type) LIKE '%perfil%'
      OR lower(sv.account_type) LIKE '%pantalla%'
    )
  GROUP BY ci.service_name
),
pending_by_name AS (
  SELECT service_name, sum(pending_count) AS pending_count
  FROM (
    SELECT * FROM pending_individual
    UNION ALL
    SELECT * FROM pending_combo
  ) p
  GROUP BY service_name
)
SELECT
  bn.service_name,
  CASE
    WHEN bn.force_available THEN
      greatest(bn.total_profiles - bn.individual_used - bn.combo_used - bn.extra_used - coalesce(pn.pending_count, 0), 1)
    ELSE
      bn.total_profiles - bn.individual_used - bn.combo_used - bn.extra_used - coalesce(pn.pending_count, 0)
  END AS profiles_available
FROM by_name bn
LEFT JOIN pending_by_name pn ON lower(btrim(pn.service_name)) = lower(btrim(bn.service_name));
$function$;
```

### 2026-09-01 — El cupo extra puede aplicar a OTRO servicio del catálogo (pendiente de aplicar)
Corrige la entrada anterior ("Cupo extra de perfil como correos, no como
cuenta vinculada"): el campo booleano `offers_extra_profile_slots` sumaba el
+2 al cupo de la PROPIA cuenta (mismo `service_name`), pero el caso real es
que el cupo extra suele ser para un producto DISTINTO del catálogo — ej. la
cuenta de proveedor "Netflix Perfil" (elizabeth, respalda el producto "1
Pantalla") puede prestarle 2 cupos al producto "Perfil Extra", que es una
fila separada en `services` con su propio `provider_accounts` dedicado
("Perfil Extra", britoalondra787). Con el booleano, el +2 quedaba atrapado
en el pool de "Netflix Perfil" y nunca llegaba al pool de "Perfil Extra",
por lo que ese producto seguía mostrando stock aunque los 2 cupos ya
tuvieran correo cargado.

Se reemplaza `offers_extra_profile_slots` (boolean) por
`extra_profile_target_service` (text, nullable): el nombre exacto de
`services.name` al que aplican los 2 cupos extra de esta cuenta (vacío =
no presta cupo extra a nadie). `get_provider_stock()` deja de sumarle nada
al cupo propio de la cuenta que presta (vuelve a ser exactamente su
`total_profiles` vs su uso real, sin el +2). `get_public_stock()` suma el
bono al pool del `service_name` indicado en `extra_profile_target_service`
(2 cupos por cuenta que lo presta, menos los que ya tengan correo cargado),
sin importar si ese servicio coincide con el propio de la cuenta que presta.

```sql
alter table public.provider_accounts
  add column if not exists extra_profile_target_service text;

alter table public.provider_accounts
  drop column if exists offers_extra_profile_slots;

DROP FUNCTION public.get_provider_stock();

CREATE FUNCTION public.get_provider_stock()
RETURNS TABLE(
  id uuid,
  service_name text,
  credential_email text,
  total_profiles integer,
  is_active boolean,
  expiry_date date,
  force_available boolean,
  extra_profile_target_service text,
  extra_profile_email_1 text,
  extra_profile_email_2 text,
  profiles_used bigint,
  profiles_available bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
WITH decrypted_accounts AS (
  SELECT pa.id, pa.service_name,
         public._try_decrypt_legacy(pa.credential_email, private.enc_key()) AS credential_email,
         pa.total_profiles, pa.is_active, pa.expiry_date, pa.force_available,
         pa.extra_profile_target_service, pa.extra_profile_email_1, pa.extra_profile_email_2
  FROM public.provider_accounts pa
)
SELECT
  da.id, da.service_name, da.credential_email, da.total_profiles, da.is_active, da.expiry_date, da.force_available,
  da.extra_profile_target_service, da.extra_profile_email_1, da.extra_profile_email_2,
  (
    count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
    count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected'))
  ) AS profiles_used,
  CASE
    WHEN da.force_available THEN
      greatest(
        da.total_profiles - (
          count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
          count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected'))
        ), 1
      )
    ELSE
      da.total_profiles - (
        count(DISTINCT s.id) FILTER (WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')) +
        count(DISTINCT ci.id) FILTER (WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected'))
      )
  END AS profiles_available
FROM decrypted_accounts da
LEFT JOIN public.subscriptions s ON s.provider_account_id = da.id
LEFT JOIN public.combo_subscription_items ci ON ci.provider_account_id = da.id
LEFT JOIN public.subscriptions cs ON cs.id = ci.subscription_id
WHERE public.has_role(auth.uid(), 'admin')
GROUP BY da.id, da.service_name, da.credential_email, da.total_profiles, da.is_active, da.expiry_date,
         da.force_available, da.extra_profile_target_service, da.extra_profile_email_1, da.extra_profile_email_2;
$function$;

GRANT EXECUTE ON FUNCTION public.get_provider_stock() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_stock()
RETURNS TABLE(service_name text, profiles_available bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
WITH capacity AS (
  SELECT pa.id, trim(lower(pa.service_name)) AS service_key, pa.total_profiles, pa.force_available
  FROM public.provider_accounts pa
  WHERE pa.is_active = true
),
individual_usage AS (
  SELECT c.id, count(s.id) AS used
  FROM capacity c
  LEFT JOIN public.subscriptions s ON s.provider_account_id = c.id AND s.status NOT IN ('cancelled', 'expired', 'rejected')
  GROUP BY c.id
),
combo_usage AS (
  SELECT c.id, count(m.id) AS used
  FROM capacity c
  LEFT JOIN (
    SELECT ci.id, ci.provider_account_id
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected') AND ci.provider_account_id IS NOT NULL
  ) m ON m.provider_account_id = c.id
  GROUP BY c.id
),
by_name AS (
  SELECT
    c.service_key,
    sum(c.total_profiles) AS total_profiles,
    sum(coalesce(iu.used, 0)) AS individual_used,
    sum(coalesce(cu.used, 0)) AS combo_used,
    bool_or(c.force_available) AS force_available
  FROM capacity c
  LEFT JOIN individual_usage iu ON iu.id = c.id
  LEFT JOIN combo_usage cu ON cu.id = c.id
  GROUP BY c.service_key
),
extra_bonus_by_target AS (
  -- Cupos extra que cuentas de OTRO servicio le prestan a este: 2 por cada
  -- cuenta que lo presta, menos los que ya tengan correo de cliente cargado.
  SELECT
    trim(lower(pa.extra_profile_target_service)) AS service_key,
    count(*) * 2 AS bonus_capacity,
    sum(
      (CASE WHEN nullif(btrim(pa.extra_profile_email_1), '') IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN nullif(btrim(pa.extra_profile_email_2), '') IS NOT NULL THEN 1 ELSE 0 END)
    ) AS bonus_used
  FROM public.provider_accounts pa
  WHERE pa.is_active = true
    AND pa.extra_profile_target_service IS NOT NULL
    AND btrim(pa.extra_profile_target_service) <> ''
  GROUP BY trim(lower(pa.extra_profile_target_service))
),
pending_individual AS (
  SELECT trim(lower(s.service_name)) AS service_key, count(*) AS pending_count
  FROM public.subscriptions s
  LEFT JOIN public.services sv ON sv.id = s.service_id
  WHERE s.status NOT IN ('cancelled', 'expired', 'rejected')
    AND s.credential_email IS NULL
    AND (
      sv.account_type IS NULL
      OR lower(sv.account_type) LIKE '%perfil%'
      OR lower(sv.account_type) LIKE '%pantalla%'
    )
  GROUP BY trim(lower(s.service_name))
),
pending_combo AS (
  SELECT trim(lower(ci.service_name)) AS service_key, count(*) AS pending_count
  FROM public.combo_subscription_items ci
  JOIN public.subscriptions cs ON cs.id = ci.subscription_id
  LEFT JOIN public.services sv ON sv.id = ci.service_id
  WHERE cs.status NOT IN ('cancelled', 'expired', 'rejected')
    AND ci.credential_email IS NULL
    AND (
      sv.account_type IS NULL
      OR lower(sv.account_type) LIKE '%perfil%'
      OR lower(sv.account_type) LIKE '%pantalla%'
    )
  GROUP BY trim(lower(ci.service_name))
),
pending_by_name AS (
  SELECT service_key, sum(pending_count) AS pending_count
  FROM (
    SELECT * FROM pending_individual
    UNION ALL
    SELECT * FROM pending_combo
  ) p
  GROUP BY service_key
),
-- Un servicio puede no tener NINGUNA cuenta propia activa y depender por
-- completo del cupo que le prestan otras cuentas (ej. "Perfil Extra") — sin
-- este UNION, esa fila nunca aparecería y la tienda lo trataría como
-- "sin dato = disponible" en vez de calcular su stock real.
all_keys AS (
  SELECT service_key FROM by_name
  UNION
  SELECT service_key FROM extra_bonus_by_target
)
SELECT
  ak.service_key AS service_name,
  CASE
    WHEN coalesce(bn.force_available, false) THEN
      greatest(
        coalesce(bn.total_profiles, 0) + coalesce(eb.bonus_capacity, 0)
        - coalesce(bn.individual_used, 0) - coalesce(bn.combo_used, 0) - coalesce(eb.bonus_used, 0)
        - coalesce(pn.pending_count, 0),
        1
      )
    ELSE
      coalesce(bn.total_profiles, 0) + coalesce(eb.bonus_capacity, 0)
      - coalesce(bn.individual_used, 0) - coalesce(bn.combo_used, 0) - coalesce(eb.bonus_used, 0)
      - coalesce(pn.pending_count, 0)
  END AS profiles_available
FROM all_keys ak
LEFT JOIN by_name bn ON bn.service_key = ak.service_key
LEFT JOIN extra_bonus_by_target eb ON eb.service_key = ak.service_key
LEFT JOIN pending_by_name pn ON pn.service_key = ak.service_key;
$function$;
```

### 2026-09-01 — Producto madre unificado y ganancia por tipo de comprador en Costos de proveedor (pendiente de aplicar)
En "Costos de proveedor" (`provider_costs`), solo el tipo `account` (cuenta
completa) tomaba su costo del producto madre gestionado en Proveedores
(`providers`, vía `provider_id`); el tipo `profile` (perfil directo) se
cargaba a mano sin vínculo económico a Proveedores, aunque sí exigía elegir
un `service_id` del catálogo para saber a qué producto de la tienda
corresponde. Se unifica: el selector "Vincular a proveedor" ahora aplica a
ambos tipos — para `profile` copia el costo *por perfil* del producto madre
(`cost_per_account / profiles_per_account`, ya que un producto madre de
perfil directo se registra con `profiles_per_account = 1`), sin tocar el
`service_id` que sigue siendo obligatorio y aparte. No requiere cambios de
esquema (`providers.profiles_per_account = 1` ya representa un perfil
directo).

Además, `computeProfileEconomics()` (solo para `tipo = 'account'`, donde una
misma cuenta reparte perfiles entre varios compradores) estimaba la ganancia
de los perfiles activos sin pago real registrado usando siempre el mismo
"Precio de venta por perfil" (autocompletado con el default de reseller),
sin distinguir si ese perfil en particular es de un reseller o de un
cliente particular — que pagan precios distintos. Se agrega una función
nueva y aditiva (no reemplaza ni modifica `get_active_profile_counts_by_email()`
ni `get_active_profile_revenue_by_email()`, reutiliza exactamente su misma
lógica de desencriptado/matcheo de `credential_email` y de conteo de
combos) que desglosa, por cuenta, cuántos perfiles activos son de resellers
y cuántos de clientes particulares, y cuántos de cada grupo ya tienen pago
real registrado. El frontend usa ese desglose para repartir la porción
estimada entre el precio de reseller y el precio de cliente normal del
servicio, en vez de asumir un único precio para todos. SQL (función nueva,
correr a mano en el editor SQL de Supabase):

```sql
CREATE OR REPLACE FUNCTION public.get_active_profile_buyer_breakdown_by_email(p_emails text[])
RETURNS TABLE(
  account_email text,
  reseller_active_count bigint,
  client_active_count bigint,
  reseller_priced_count bigint,
  client_priced_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  _enc_key text := private.enc_key();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not authorized'; END IF;

  RETURN QUERY
  WITH latest_payment AS (
    SELECT DISTINCT ON (p.subscription_id) p.subscription_id, p.amount
    FROM public.payment_history p
    WHERE p.status = 'approved' AND p.subscription_id IS NOT NULL
    ORDER BY p.subscription_id, p.created_at DESC
  ),
  active_subs AS (
    SELECT
      lower(trim(public._try_decrypt_legacy(s.credential_email, _enc_key))) AS decrypted_email,
      public.has_role(s.user_id, 'reseller') AS is_reseller,
      (lp.amount IS NOT NULL) AS is_priced
    FROM public.subscriptions s
    LEFT JOIN latest_payment lp ON lp.subscription_id = s.id
    WHERE s.status = 'active' AND s.credential_email IS NOT NULL
  ),
  active_combo_items AS (
    SELECT
      lower(trim(public._try_decrypt_legacy(ci.credential_email, _enc_key))) AS decrypted_email,
      public.has_role(cs.user_id, 'reseller') AS is_reseller,
      false AS is_priced
    FROM public.combo_subscription_items ci
    JOIN public.subscriptions cs ON cs.id = ci.subscription_id
    WHERE cs.status = 'active' AND ci.credential_email IS NOT NULL
  ),
  all_active AS (
    SELECT decrypted_email, is_reseller, is_priced FROM active_subs
    UNION ALL
    SELECT decrypted_email, is_reseller, is_priced FROM active_combo_items
  )
  SELECT
    e.email AS account_email,
    COUNT(*) FILTER (WHERE a.is_reseller) AS reseller_active_count,
    COUNT(*) FILTER (WHERE NOT a.is_reseller) AS client_active_count,
    COUNT(*) FILTER (WHERE a.is_reseller AND a.is_priced) AS reseller_priced_count,
    COUNT(*) FILTER (WHERE NOT a.is_reseller AND a.is_priced) AS client_priced_count
  FROM unnest(p_emails) AS e(email)
  LEFT JOIN all_active a ON a.decrypted_email = lower(trim(e.email))
  GROUP BY e.email;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_active_profile_buyer_breakdown_by_email(text[]) TO authenticated;
```

Verificación sugerida tras correrla: para cualquier email con costos activos,
`reseller_active_count + client_active_count` debe dar el mismo total que ya
devuelve `get_active_profile_counts_by_email()`, y
`reseller_priced_count + client_priced_count` debe dar el mismo total que
`priced_count` de `get_active_profile_revenue_by_email()` — son la misma
base de datos vista con un desglose adicional, no un conteo paralelo.

---

### 2026-09-09 — Reclamo atómico del último cupo de stock + refresco periódico del catálogo
Antes, si quedaba 1 solo perfil disponible de un servicio, nada impedía
vender de más de dos formas: (a) un mismo cliente agregaba una 2ª unidad
al carrito sin que nadie mirara el stock una vez que el producto ya
estaba ahí, y (b) dos clientes DISTINTOS podían agarrar, cada uno, ese
mismo último cupo casi al mismo tiempo — esto último no se puede resolver
comparando solo contra el stock cacheado en el frontend, siempre hay una
ventana donde los dos "ven" 1 disponible. Se agrega la tabla
`stock_reservations` (una fila por usuario+servicio, con `quantity` y
`expires_at`) y tres funciones `SECURITY DEFINER`:
- `claim_stock_unit()`: intenta reclamar atómicamente 1 unidad más (la 1ª
  o cualquier adicional) — bloquea con `SELECT ... FOR UPDATE` las cuentas
  de proveedor de ese servicio (incluidas las que aportan cupo extra vía
  `extra_profile_target_service`) hasta el final de la transacción, así
  que dos reclamos concurrentes para el mismo servicio quedan en fila: el
  segundo ve el cupo ya descontado por el primero. Devuelve `false` si no
  queda cupo. De paso limpia reservas vencidas (no hay `pg_cron` en este
  proyecto, expiración perezosa + housekeeping oportunista).
- `release_one_stock_unit()`: baja la reserva en 1 (o la borra si llega a
  0) — al bajar la cantidad en el carrito sin sacar el ítem del todo.
- `release_stock_reservation()`: la borra entera — al sacar el ítem del
  carrito o al concretar la compra.

`get_public_stock()` resta las reservas activas (`expires_at > now()`,
sumando `quantity` por servicio a través de todos los usuarios) igual que
ya restaba las ventas `pending` sin credencial — así el servicio aparece
sin stock para todos los demás clientes mientras dure cualquier reserva,
propia o de otro cliente. Solo cubre servicios individuales: los combos
dependen del stock de sus servicios incluidos, no de un cupo propio, así
que `get_combo_stock()` (que además no está versionada, solo vive en
producción) no se tocó.

El frontend llama `claim_stock_unit()` antes de agregar CUALQUIER unidad
de un servicio no-combo (`ProductCard.tsx`, `CartPage.tsx`) — si falla,
muestra un modal (`ImmediateStockLimitModal.tsx`) con dos variantes de
texto según si ya tenía otra unidad garantizada en el carrito o si
directamente se quedó sin cupo justo ahora, y ofrece consultar por
WhatsApp si se puede reponer. `useProviderStockMap.ts`/`useComboStockMap.ts`
pasan de cachear "hasta que alguien remonte el componente" a re-consultar
cada 20s mientras haya al menos una tarjeta del catálogo en pantalla, así
una reserva liberada por otro cliente se refleja sola sin depender de que
alguien navegue o recargue la página.

SQL completo (tabla + las tres funciones + `get_public_stock()`
actualizada) en `supabase/migrations/20260909040000_stock_reservations.sql`
— como siempre, ese archivo no se aplica solo, hay que pegarlo a mano en
el SQL Editor de Supabase.

---

### 2026-09-09 — Nueva duración de plan "18 Meses"
Se agrega `{ label: '18 Meses', days: 540 }` a `PLAN_DURATION_OPTIONS`
(`src/lib/durationVariants.ts`, puebla el `&lt;select&gt;` de "Tipo de Plan" en
`InventorySection.tsx`) y `'18 Meses': 540` a `PLAN_TYPE_TO_DAYS`
(`src/lib/durationManager.ts`, la fuente única de verdad que
`subscriptionManager.ts`, `orderService.ts` y `useOrderSync.ts` usan para
calcular la vigencia real). Son dos tablas separadas y desincronizadas
entre sí (la primera alimenta el dropdown del admin, la segunda decide la
duración real al aprobar el pago/crear la suscripción/renovar) — agregar
la duración solo en una de las dos deja el dropdown mostrando "18 Meses"
pero bloqueando la operación con "Tipo de Plan no reconocido" al momento
de aprobar. Ese mensaje de error estaba además duplicado literalmente en
6 lugares (`subscriptionManager.ts` x2, `orderService.ts`,
`useOrderSync.ts` x2, `ManualSubscriptionModal.tsx`) con la lista de
valores válidos hardcodeada — se actualizaron los 6 para no dejar un
mensaje desactualizado.

`validate_order_total()` (el trigger que valida que el total de la orden
coincida con el catálogo) solo reconocía 15 días/1/3/6 meses/1 año en el
`CASE` que parsea la duración del `product_name` — una línea de "18
Meses" caía al `ELSE NULL`, lo que no rechazaba el checkout (la
validación cae a comparar contra la variante más barata que comparte
nombre, que sigue pasando la tolerancia del 5%) pero dejaba esa duración
sin validar el precio real, mismo hueco ya documentado para gaming en la
migración anterior. Se agrega `WHEN '18 meses' THEN 540` al `CASE`. SQL
completo en
`supabase/migrations/20260909050000_validate_order_total_recognizes_18_months.sql`
— no se aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.
`enforce_subscription_price_on_insert()`/`enforce_gaming_topup_price()`
no necesitaron cambios: validan por `service_id`/`gaming_product_id`
(FK al catálogo), no por texto de duración — una fila nueva de servicio
de 18 meses con su propio precio ya funciona con esos dos triggers tal
como están. `CartPage.tsx` (`PLAN_ADJECTIVES`) tampoco necesitó cambios:
su fallback a `formatDurationLabel()` ya produce "18 meses" sin romperse.

---

### 2026-09-10 — `lock_timeout` en `claim_stock_unit()` (incidente: web colgada tras varias compras seguidas)
`claim_stock_unit()` (creada el día anterior en
`20260909040000_stock_reservations.sql`) hace `select ... for update` sobre
las filas de `provider_accounts` del servicio comprado, sin ningún límite
de tiempo de espera. El 2026-09-10, después de una ráfaga de compras
seguidas (streaming + varios pedidos gaming), la web quedó completamente
colgada: en el Service Worker (`public/sw.js`) el `fetch(request)` que
reenvía cada llamada a Supabase tampoco tenía timeout, así que cuando una
consulta quedó esperando ese lock, la promesa nunca resolvió ni rechazó, y
el navegador de todo el mundo (no solo de quien compraba) se quedó
esperando para siempre — varios hooks de la home además re-disparaban su
fetch en cada evento de Realtime sin debounce, apilando docenas de
requests duplicados sobre los que ya estaban colgados.

Fix de dos partes:
- `public/sw.js`: el fetch a Supabase ahora corre con un `AbortController`
  con timeout de 15s (antes ninguno), devolviendo 503 en vez de colgar la
  respuesta indefinidamente.
- `claim_stock_unit()`: se agrega `set lock_timeout to '5s'` a la función,
  para que si no consigue el lock rápido falle con error en vez de
  encolarse sin límite. Es seguro: `claimStockUnit()`
  (`src/lib/shop/stockReservations.ts`) ya trata cualquier error del RPC
  como "no bloquear la compra por un problema ajeno al stock real" (mismo
  criterio que ya usaba para errores de red), así que un timeout de lock
  no puede tumbar un checkout legítimo.

De paso se agregó debounce/guard contra fetches apilados en los hooks que
se re-disparan por Realtime sobre las mismas tablas: `useProducts.ts`,
`useGamingProducts.ts`, `useServices.ts`, `useGamingSalesData.ts`,
`StandaloneCatalog.tsx` (su auto-refresco de 30s) y el `fetchAll()` de
`useSubscriptionsAdminData.ts` (dispara por cada fila de
`payment_history`, y una compra inserta varias).

SQL completo (misma función, solo agrega el `set lock_timeout`) en
`supabase/migrations/20260910000000_claim_stock_unit_lock_timeout.sql` —
no se aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

---

### 2026-09-10 — Rediseño post-incidente: lock más liviano en `claim_stock_unit()` y límites de rol
Segunda parte del mismo incidente, ahora enfocada en que no vuelva a
pasar y en que la base aguante más carga concurrente:

- `claim_stock_unit()` cambia el `select ... for update` sobre las filas
  de `provider_accounts` del servicio por un `pg_advisory_xact_lock`
  con clave = el nombre del servicio. Da la misma exclusión mutua
  necesaria entre compras concurrentes del mismo servicio, pero sin
  bloquear ninguna fila real (antes competía sin necesidad con
  ediciones de catálogo del admin sobre esas mismas cuentas) y más
  barato de tomar/soltar. Sigue respetando el `lock_timeout` de 5s.
- El `delete from stock_reservations where expires_at < now()`
  (housekeeping de reservas vencidas) se movió a ANTES de tomar el
  advisory lock — no necesita exclusión mutua, así que ya no alarga la
  sección crítica que sí debe serializarse por servicio.
- Nuevo índice `idx_stock_reservations_expires_at`: ese mismo `delete`
  corría como *seq scan* completo de la tabla en cada claim.
- `alter role authenticated/anon set statement_timeout = '20s'` y
  `set idle_in_transaction_session_timeout = '15s'`: red de seguridad a
  nivel de rol para que ninguna consulta ni transacción abierta y
  abandonada (una conexión colgada, un cliente desconectado a mitad de
  camino) pueda volver a agotar el pool de conexiones indefinidamente,
  sea cual sea la causa puntual. Si alguna consulta legítima empieza a
  fallar por esto, es señal de que hay que optimizarla, no de subir el
  timeout a ciegas.

Del lado del frontend, `useProducts.ts`, `useServices.ts` y
`StandaloneCatalog.tsx` pedían la tabla `services` cada uno por su
cuenta, con su propio canal de Realtime — cada visita a la home
disparaba 3 queries y abría 3 websockets para el mismo dato (el mismo
patrón de "fuentes de datos duplicadas" ya documentado en este
historial, aplicado esta vez a un hook de React en vez de a un
trigger). Se creó `src/lib/shop/servicesStore.ts`: una única consulta y
un único canal de Realtime compartidos, con debounce; los tres ahora
solo leen/filtran ese snapshot cacheado. `StandaloneCatalog.tsx` perdió
de paso su parche incremental por evento de Realtime (INSERT/UPDATE/
DELETE fila por fila) a cambio de un refetch completo pero debounced
del store compartido — algo menos instantáneo (hasta 500ms de latencia)
pero mucho más simple y sin una tercera suscripción redundante.

SQL completo en
`supabase/migrations/20260910020000_claim_stock_unit_advisory_lock_and_role_timeouts.sql`
— no se aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

No se tocó el modelo de datos de `provider_accounts`/`get_public_stock()`
en sí (seguir pasando de un conteo agregado a filas de cupo individual
con `FOR UPDATE SKIP LOCKED` sería el siguiente paso para eliminar del
todo la serialización entre compras del mismo servicio, no solo
abaratarla) — es un cambio de mayor alcance que toca la gestión de
cuentas de proveedor del admin, y se dejó fuera de este cambio por
riesgo/beneficio en un sistema que acababa de recuperarse de una caída.

### 2026-09-22 — `validate_order_total()` sumaba el descuento de bundle-promotion al de código/cantidad

Auditoría general de descuentos (pedida por el usuario) encontró que
`validate_order_total()` y su hermano `enforce_subscription_price_on_insert()`
(este último corregido el 2026-09-13 al agregar bundle promotions) trataban
el descuento de bundle-promotion de forma distinta: `enforce_subscription_price_on_insert`
toma el mayor entre el descuento de código/cantidad y el de bundle
(`GREATEST` de porcentajes, excluyentes entre sí), pero `validate_order_total`
aplicaba primero el descuento de código/cantidad sobre el total y **después
restaba aparte** el descuento de bundle sobre ese total ya descontado — los
sumaba en vez de tomar el mayor. Mismo patrón de "hermanos desincronizados"
ya documentado en este historial (ver el incidente del código promocional
del 2026-09-08 en `CLAUDE.md`), esta vez entre bundle promotions y
código/cantidad en vez de entre código promocional y precio base.

Impacto real: no permitía cobrar de menos en el checkout normal (el monto
que efectivamente se cobra sale de `subscriptions.custom_price` /
`gaming_topup_orders.custom_price`, ya acotados por sus propios triggers) —
era un piso de validación de `orders.total` más permisivo de lo debido,
explotable solo insertando en `orders` a mano por fuera del carrito.

Fix: `validate_order_total()` ahora calcula dos totales candidatos por
separado (solo código/cantidad, solo bundle) y usa el menor de los dos
(`LEAST`) como piso aceptado, en vez de aplicar ambos descuentos en
cadena.

SQL completo en
`supabase/migrations/20260922120000_fix_validate_order_total_bundle_promo_stacking.sql`
— no se aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

### 2026-09-22 — El toggle "Descuento activo" del admin no tenía efecto para el cliente (RLS de `app_settings`)

El usuario reportó que apagó "Descuento activo" en Ajustes y el carrito
seguía mostrando el 10% de "Descuento por llevar 2+ servicios". Se confirmó
corriendo `select policyname, cmd, roles, qual from pg_policies where
tablename = 'app_settings';` en el SQL Editor: las políticas de `SELECT`
para `anon` y `authenticated` tienen una whitelist de claves públicas que
nunca incluyó `discount_active` — solo `discount_enabled`,
`discount_min_items` y `discount_percentage`. Un cliente normal nunca pudo
leer esa fila; `loadDiscountSettings()` en `cartStore.ts` caía siempre a su
default hardcodeado `active: true`, sin importar lo que el admin
configurara.

Como `validate_order_total` sí lee esta misma clave sin estar sujeto a RLS
(corre `SECURITY DEFINER`), veía el valor real (`false`) mientras el
carrito seguía cobrando con el descuento fantasma — en cuanto un cliente
intentara pagar con el descuento desactivado por el admin, el trigger
habría rechazado el pedido con "El total del pedido no coincide con los
precios del catálogo" (mismo síntoma del incidente de códigos
promocionales del 2026-09-08, en sentido inverso: acá el frontend
prometía un descuento que el backend no reconocía).

Fix: agregar `discount_active` a la whitelist de ambas políticas de
lectura pública, igual que ya estaban las otras 3 claves de descuento. De
paso, `loadDiscountSettings()` ahora loguea el `error` de la consulta en
vez de descartarlo en silencio (no soluciona un filtrado por RLS, pero deja
rastro si vuelve a fallar por otro motivo).

SQL completo en
`supabase/migrations/20260922180000_app_settings_expose_discount_active.sql`
— no se aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

### 2026-09-23 — Opción "Solicitar contraseña al cliente" por producto + confirmación de datos

Pedido del usuario: para ciertos productos de streaming, además del correo
(`requires_email`, ya existente) hace falta pedirle al cliente su propia
contraseña, y mostrarle una pantalla de confirmación con los datos
escritos antes de agregarlo al carrito.

- `services.requires_password` (boolean, default false): mismo patrón que
  `requires_email`, toggle nuevo en Inventario junto al de correo.
- `subscriptions.requested_password` (text): la contraseña que escribe el
  cliente. A diferencia de `requested_email` (texto plano, mismo criterio
  que ya tenía el proyecto), esta se cifra — se decidió así porque es un
  dato más sensible. Un trigger `encrypt_requested_password()` (BEFORE
  INSERT) la cifra automáticamente con el mismo esquema que ya usa
  `provider_accounts`/`subscriptions` para `credential_email`/
  `credential_password` (`private.enc_key()` + `pgp_sym_encrypt`), así que
  el checkout sigue haciendo un INSERT normal con el valor en texto plano,
  igual que ya hacía con `requested_email`. Solo corre en INSERT, no en
  UPDATE — igual que `requested_email`, este dato no se edita después de
  creado desde ninguna UI.
- `get_subscription_requested_password(_subscription_id)`: RPC admin-only
  (mismo criterio que `get_subscription_credentials`) para que
  `EditSubscriptionModal` pueda mostrar la contraseña descifrada al admin
  que va a configurar el pedido.
- En el frontend, `ProductCard.tsx` (`ensureAccountEmail`, ahora también
  gatea por `requires_password`) agrega un SEGUNDO paso al modal de
  correo/contraseña: antes tenía un solo botón "Confirmar" que resolvía el
  flujo al toque; ahora "Continuar" pasa a una pantalla de revisión en
  solo lectura (con la contraseña oculta por defecto, botón para
  mostrarla) y recién ahí "Confirmar y agregar" agrega el producto al
  carrito — así un typo en el correo o la contraseña se puede corregir
  antes de que quede fijado en la cuenta.
- `requires_password`/`requires_email` de combos se resuelven con la misma
  consulta compartida (`useComboEmailRequirementMap`/
  `useComboPasswordRequirementMap` en `useComboEmailRequirement.ts`), sin
  duplicar el fetch de `combo_items`/`services`.
- Alcance: solo streaming (`services`/`subscriptions`). Gaming
  (`gaming_products`/`gaming_topup_orders`) tiene su propio flujo de
  `requires_email` completamente separado (otro componente, otra tabla) y
  quedó sin tocar en este cambio — decisión explícita del usuario, no un
  olvido.
- Todas las consultas/escrituras a `services.requires_password` y el
  INSERT a `subscriptions.requested_password` tienen el mismo fallback que
  ya usa `is_renewable`: si la migración todavía no corrió, se reintenta
  sin la columna nueva en vez de romper el catálogo o el checkout de
  cualquier producto.

SQL completo en
`supabase/migrations/20260923000000_requires_password_and_requested_password.sql`
— no se aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

### 2026-09-26 — El reseller no podía renombrar a su cliente
`prevent_subscription_sensitive_self_update()` fue re-creada el 2026-09-01
(`20260901013616`) a partir de la versión vieja y volvió a revertir, para
todo no-admin, `profile_name`, `profile_pin` y `reseller_sale_price` —
deshaciendo el fix del 2026-08-19. El panel de reseller mostraba "Cambios
guardados" pero el nombre del cliente/PIN/precio volvía al valor anterior.
Se liberan esas tres columnas solo para el rol `reseller`; un cliente final
sigue sin poder tocarlas. SQL en
`supabase/migrations/20260926000000_reseller_can_edit_profile_name_pin_sale_price.sql`
— no se aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

### 2026-09-26 — Ranking público de más vendidos
`get_public_top_sellers(days_window, limit_count)`: ids de los servicios
más vendidos en los últimos N días (misma regla de "venta" que el panel de
Ventas: `active`/`confirmed`, sin pruebas), para el cuadro "Destacados de
hoy" de la home. Ejecutable por `anon`; a diferencia de
`get_top_selling_services()` (no versionada, devuelve `total_usd`), no
expone cantidades ni montos. SQL en
`supabase/migrations/20260926010000_get_public_top_sellers.sql` — no se
aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

### 2026-09-27 — Rebajas de precio por tiempo limitado
Tabla `service_price_promotions` (Admin → Promociones → "Rebajas por
tiempo limitado", solo streaming). Mientras una rebaja está activa,
`sync_service_promotions()` reemplaza `services.price` por el precio promo
y guarda el regular en `services.promo_regular_price` (+ `promo_ends_at`);
al vencer lo restaura. Corre por `pg_cron` cada minuto y, como respaldo, la
tienda la llama al cargar el catálogo y antes de pagar. Guards:
`guard_services_price_promotion` impide cambiar el precio de un servicio
con rebaja activa (se restauraría un regular viejo) y
`guard_service_price_promotions` limita qué se puede editar según el
estado. `cancel_service_price_promotion()` termina una rebaja al instante.

Reseller: paga el precio promo igual que el cliente, salvo que su precio
normal (calculado sobre el precio REGULAR) sea menor. Para eso se tocaron
`validate_order_total()`, `enforce_subscription_price_on_insert()` y
`get_reseller_demo_prices()`; en el frontend, `resolveResellerUnitPrice()`
en `src/lib/resellerPricing.ts`. SQL en
`supabase/migrations/20260927000000_service_price_promotions.sql` — no se
aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

### 2026-09-28 — Color de tarjeta para gaming y gift cards
`gaming_products.color` y `gaming_products.secondary_color`: mismo ajuste de
color que ya tenía streaming (`services.color`), ahora en Admin → Inventario
gaming. El panel replica el color en todas las denominaciones del mismo
juego (la tienda agrupa por `game_name`); sin color, se usa el estilo
automático por nombre. No toca precios ni triggers/RLS. SQL en
`supabase/migrations/20260928000000_gaming_products_card_colors.sql` — no se
aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

### 2026-09-28 — Carritos sin completar: guardado, visitantes y vista cerrada
Estado real consultado en producción: `cart_snapshots` solo tenía políticas
de SELECT/DELETE para admins, sin INSERT/UPDATE — el carrito de los
clientes nunca se guardaba (el panel mostraba siempre 0) y "Quitar
producto" del admin no persistía. Además `abandoned_carts_view` corría sin
`security_invoker`, salteando la RLS (exponía nombre/email/teléfono).
Se agrega `save_cart_snapshot()` como única vía de guardado (valida tamaño,
límite por IP para visitantes), soporte de visitantes sin cuenta
(`guest_id`, `user_id` opcional), política de UPDATE para admins, vista con
visitantes y `security_invoker = true`, y limpieza de carritos de
visitantes con más de 30 días. En el frontend, la purga de 30 minutos del
carrito ya no vacía el snapshot del admin y las renovaciones quedan
marcadas. SQL en
`supabase/migrations/20260928010000_cart_snapshots_guests_and_write_access.sql`
— no se aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

### 2026-11-01 — API de ganancia para la billetera (`profit-api`)
`profit_api_subscription_emails()`: correo de cuenta descifrado por
suscripción, ejecutable solo por la `service_role` (no anon/authenticated),
para que la Edge Function `profit-api` clasifique el costo de ventas en
cuentas compartidas igual que el panel. Sin ella la API funciona, pero esas
ventas quedan con costo pendiente. SQL en
`supabase/migrations/20261101000000_profit_api_subscription_emails.sql` —
no se aplica solo, hay que pegarlo a mano en el SQL Editor de Supabase.

### 2026-11-16 — Se quita el cron `sync-service-promotions`
La tarea de pg_cron que corría `sync_service_promotions()` cada minuto
mantenía la base despierta 24/7 (≈5 créditos de Cloud por día). Se
desprograma; las promociones de precio se activan/vencen bajo demanda desde
la web (al cargar el catálogo, antes de pagar y desde Admin → Promociones).
La función no cambia. SQL en
`supabase/migrations/20261116000000_unschedule_sync_service_promotions.sql`.

### 2026-11-16 — `cleanup-receipts` pasa a la mañana
La limpieza diaria de comprobantes se movía a las 03:00 VET y despertaba la
base de madrugada. Ahora corre a las 08:15 VET (`15 12 * * *` UTC), junto al
resto de tareas diarias (08:00–09:00 VET). Ya aplicado en la base. SQL en
`supabase/migrations/20261116010000_reschedule_cleanup_receipts_morning.sql`.

### 2026-12-03 — Binance Pay ID: margen de 10 minutos tras el plazo
`check_read_only_binance_payment()` aceptaba solo transferencias dentro de los
5 minutos exactos de la orden, así que un pago enviado al final o que Binance
listaba con retraso nunca se confirmaba. Ahora acepta hasta 10 minutos
después y solo marca la orden como vencida a los 11 minutos. Ya aplicado en
la base. SQL en `supabase/migrations/20261203050000_binance_transfer_grace_window.sql`.

---

**Nota de precisión**: algunas políticas y funciones mencionadas como
"corregidas" (las RLS de `subscriptions` reescritas el 2026-05-16,
`get_active_profile_counts_by_email()`, el trigger `validate_order_total()`)
no tienen una migración de creación visible en este historial — existían ya
en producción, creadas directamente desde el editor SQL, antes de que
alguna migración posterior las corrigiera o las documentara.

## 2026-12-03 — Binance Pay ID: tarifa 0.01 USDT y consulta ampliada
Aplicado en vivo (drizzle/migrations/0003_binance_transfer_fee_and_extended_lookup.sql):
- `reserve_read_only_binance_checkout` suma 0.01 USDT al monto de las nuevas órdenes Pay ID.
- `check_read_only_binance_payment` gana `p_extended` (24 h antes de la orden) para «Consultar pago»; órdenes vencidas de otros compradores también cuentan como ambigüedad y exigen el ID de Orden.
