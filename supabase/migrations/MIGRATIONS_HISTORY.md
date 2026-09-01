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
propio de una cuenta de perfil extra (ej. "Netflix Perfil") se agota, se usan
automáticamente los cupos extra de su cuenta madre vinculada (ej. "Netflix Completa
Premium"), con un tope fijo de 2 perfiles extra por cuenta madre — sin tabla nueva,
reutilizando la FK `provider_account_id` que ya cuenta uso en `subscriptions`/
`combo_subscription_items`. Para que una suscripción de la cuenta madre cuente como
"perfil extra" (y no como el cupo de la cuenta completa) su servicio debe tener
`account_type` conteniendo "perfil" o "pantalla" (misma heurística ya usada en
`ProductCard.tsx`/`ProviderCatalogSection.tsx`); si es null se asume cupo de cuenta
completa. `get_provider_stock()` y `get_public_stock()` se reescriben para separar,
dentro de una cuenta madre, su propio cupo (`total_profiles`) del cupo extra fijo de 2,
y sumar ese cupo extra al disponible de cualquier cuenta de perfil que la tenga como
`parent_account_id`. SQL completo:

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
  profiles_available bigint,
  extra_profile_used bigint,
  extra_profile_available bigint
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
sub_usage AS (
  SELECT
    s.provider_account_id AS account_id,
    s.id AS sub_id,
    COALESCE(lower(sv.account_type) LIKE '%perfil%' OR lower(sv.account_type) LIKE '%pantalla%', false) AS is_extra_profile
  FROM public.subscriptions s
  LEFT JOIN public.services sv ON sv.id = s.service_id
  WHERE s.provider_account_id IS NOT NULL
    AND s.status NOT IN ('cancelled', 'expired', 'rejected')
),
combo_usage AS (
  SELECT
    ci.provider_account_id AS account_id,
    ci.id AS sub_id,
    COALESCE(lower(sv.account_type) LIKE '%perfil%' OR lower(sv.account_type) LIKE '%pantalla%', false) AS is_extra_profile
  FROM public.combo_subscription_items ci
  JOIN public.subscriptions cs ON cs.id = ci.subscription_id
  LEFT JOIN public.services sv ON sv.id = ci.service_id
  WHERE ci.provider_account_id IS NOT NULL
    AND cs.status NOT IN ('cancelled', 'expired', 'rejected')
),
usage_all AS (
  SELECT account_id, sub_id, is_extra_profile FROM sub_usage
  UNION ALL
  SELECT account_id, sub_id, is_extra_profile FROM combo_usage
),
usage_by_account AS (
  SELECT
    account_id,
    count(*) FILTER (WHERE NOT is_extra_profile) AS main_used,
    count(*) FILTER (WHERE is_extra_profile) AS extra_used
  FROM usage_all
  GROUP BY account_id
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
  CASE
    WHEN da.id IN (SELECT id FROM is_madre) THEN COALESCE(ub.main_used, 0)
    ELSE COALESCE(ub.main_used, 0) + COALESCE(ub.extra_used, 0)
  END AS profiles_used,
  CASE
    WHEN da.force_available THEN
      greatest(
        da.total_profiles - (
          CASE WHEN da.id IN (SELECT id FROM is_madre) THEN COALESCE(ub.main_used, 0)
          ELSE COALESCE(ub.main_used, 0) + COALESCE(ub.extra_used, 0) END
        ), 1
      )
    ELSE
      da.total_profiles - (
        CASE WHEN da.id IN (SELECT id FROM is_madre) THEN COALESCE(ub.main_used, 0)
        ELSE COALESCE(ub.main_used, 0) + COALESCE(ub.extra_used, 0) END
      )
  END AS profiles_available,
  CASE WHEN da.id IN (SELECT id FROM is_madre) THEN COALESCE(ub.extra_used, 0) ELSE 0 END AS extra_profile_used,
  CASE WHEN da.id IN (SELECT id FROM is_madre) AND da.is_active
    THEN greatest(2 - COALESCE(ub.extra_used, 0), 0) ELSE 0 END AS extra_profile_available
FROM decrypted_accounts da
LEFT JOIN usage_by_account ub ON ub.account_id = da.id
WHERE public.has_role(auth.uid(), 'admin');
$function$;

CREATE OR REPLACE FUNCTION public.get_public_stock()
RETURNS TABLE(service_name text, profiles_available bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
WITH capacity AS (
  SELECT pa.id, pa.service_name, pa.total_profiles, pa.force_available, pa.parent_account_id
  FROM public.provider_accounts pa
  WHERE pa.is_active = true
),
is_madre AS (
  SELECT DISTINCT parent_account_id AS id
  FROM public.provider_accounts
  WHERE parent_account_id IS NOT NULL
),
sub_usage AS (
  SELECT
    s.provider_account_id AS account_id,
    s.id AS sub_id,
    COALESCE(lower(sv.account_type) LIKE '%perfil%' OR lower(sv.account_type) LIKE '%pantalla%', false) AS is_extra_profile
  FROM public.subscriptions s
  LEFT JOIN public.services sv ON sv.id = s.service_id
  WHERE s.provider_account_id IS NOT NULL
    AND s.status NOT IN ('cancelled', 'expired', 'rejected')
),
combo_item_usage AS (
  SELECT
    ci.provider_account_id AS account_id,
    ci.id AS sub_id,
    COALESCE(lower(sv.account_type) LIKE '%perfil%' OR lower(sv.account_type) LIKE '%pantalla%', false) AS is_extra_profile
  FROM public.combo_subscription_items ci
  JOIN public.subscriptions cs ON cs.id = ci.subscription_id
  LEFT JOIN public.services sv ON sv.id = ci.service_id
  WHERE ci.provider_account_id IS NOT NULL
    AND cs.status NOT IN ('cancelled', 'expired', 'rejected')
),
usage_all AS (
  SELECT account_id, sub_id, is_extra_profile FROM sub_usage
  UNION ALL
  SELECT account_id, sub_id, is_extra_profile FROM combo_item_usage
),
usage_by_account AS (
  SELECT
    account_id,
    count(*) FILTER (WHERE NOT is_extra_profile) AS main_used,
    count(*) FILTER (WHERE is_extra_profile) AS extra_used
  FROM usage_all
  GROUP BY account_id
),
madre_extra AS (
  SELECT im.id, greatest(2 - COALESCE(ub.extra_used, 0), 0) AS extra_available
  FROM is_madre im
  JOIN public.provider_accounts pa ON pa.id = im.id AND pa.is_active = true
  LEFT JOIN usage_by_account ub ON ub.account_id = im.id
),
by_name AS (
  SELECT
    c.service_name,
    sum(c.total_profiles) AS total_profiles,
    sum(
      CASE WHEN c.id IN (SELECT id FROM is_madre) THEN COALESCE(ub.main_used, 0)
      ELSE COALESCE(ub.main_used, 0) + COALESCE(ub.extra_used, 0) END
    ) AS used,
    bool_or(c.force_available) AS force_available
  FROM capacity c
  LEFT JOIN usage_by_account ub ON ub.account_id = c.id
  GROUP BY c.service_name
),
madre_bonus_by_name AS (
  SELECT c.service_name, sum(me.extra_available) AS bonus
  FROM (
    SELECT DISTINCT service_name, parent_account_id
    FROM capacity
    WHERE parent_account_id IS NOT NULL
  ) c
  JOIN madre_extra me ON me.id = c.parent_account_id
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
      greatest(bn.total_profiles + coalesce(mb.bonus, 0) - bn.used - coalesce(pn.pending_count, 0), 1)
    ELSE
      bn.total_profiles + coalesce(mb.bonus, 0) - bn.used - coalesce(pn.pending_count, 0)
  END AS profiles_available
FROM by_name bn
LEFT JOIN madre_bonus_by_name mb ON lower(btrim(mb.service_name)) = lower(btrim(bn.service_name))
LEFT JOIN pending_by_name pn ON lower(btrim(pn.service_name)) = lower(btrim(bn.service_name));
$function$;
```

---

**Nota de precisión**: algunas políticas y funciones mencionadas como
"corregidas" (las RLS de `subscriptions` reescritas el 2026-05-16,
`get_active_profile_counts_by_email()`, el trigger `validate_order_total()`)
no tienen una migración de creación visible en este historial — existían ya
en producción, creadas directamente desde el editor SQL, antes de que
alguna migración posterior las corrigiera o las documentara.
