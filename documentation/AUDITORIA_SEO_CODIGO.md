# Auditoría de código, SEO e indexación — Vortex Streaming

> Generado el 2026-08-26. Incluye: revisión de `sitemap.xml`/`robots.txt`/meta tags, `npx tsc --noEmit`, `npx eslint .`, y revisión manual de rutas, headings, alt text y service worker.
>
> **Actualización 2026-08-26: todos los puntos accionables (secciones 1 y 2, más el favicon/manifest de la sección 4) ya fueron corregidos.** Ver el detalle de qué se hizo en cada fila. Solo quedan pendientes las limitaciones estructurales (sección 3) y algunas advertencias menores de bajo impacto.

## Resumen ejecutivo

- **TypeScript compila limpio** (`tsc --noEmit` sin errores).
- **ESLint**: 320 problemas (289 errores, 31 warnings), pero el 84% es `no-explicit-any` (deuda técnica, no bugs). Un par de patrones de riesgo real (`no-unsafe-finally`, `prefer-const`).
- **Rutas y `robots.txt`/sitemap están bien alineados** — no hay rutas huérfanas ni fugas de rutas privadas.
- El hallazgo más importante: la app es una **SPA pura sin SSR/prerendering ni URLs por producto**, lo que limita estructuralmente cuánto puede indexar Google del catálogo. A eso se suman varios problemas de metadatos (canonical duplicado, falta de H1 en `/catalog`, schema.org inválido) que sí son arreglables rápido.

---

## 1. Bugs reales — ✅ corregidos

| # | Hallazgo | Ubicación | Qué se hizo |
|---|---|---|---|
| 1.1 | Comentario falso sobre el Service Worker | `index.html` | Se eliminó el comentario duplicado *"Service workers disabled..."*, que era falso: el SW sí se registra activamente (`src/main.tsx:10` → `registerServiceWorker()` → `sw.js`). Se dejó el registro tal cual (es intencional, con guards para preview) y solo se quitó el comentario engañoso. |
| 1.2 | `return` dentro de `finally` (`no-unsafe-finally`) | `src/hooks/useProducts.ts`, `src/components/shop/StandaloneCatalog.tsx` | Reescrito como `if (isMounted) setLoading(false)` en vez de `if (!isMounted) return; setLoading(false)`, eliminando el `return` dentro de `finally`. Verificado con `npx eslint` que la regla ya no dispara. |
| 1.3 | `prefer-const` | `src/services/orderService.ts:149`, `src/hooks/useAdminSubscriptions.ts:40` | Cambiadas de `let` a `const` (se confirmó que solo se mutan propiedades, nunca se reasigna la variable). |

## 2. Problemas de SEO reales — ✅ corregidos

| # | Hallazgo | Ubicación | Qué se hizo |
|---|---|---|---|
| 2.1 | Propiedad `servesCuisine` inválida en JSON-LD | `index.html` (bloque `application/ld+json`, `@type: "Store"`) | Eliminada la línea `"servesCuisine": "Servicios digitales"`. |
| 2.2 | Canonical estático idéntico en todas las rutas | `index.html` | Resuelto vía el nuevo hook `src/hooks/useSEO.ts`, que actualiza `<link rel="canonical">` dinámicamente según la ruta (ver 2.5). |
| 2.3 | `/catalog` sin `<h1>` | `src/components/shop/StandaloneCatalog.tsx` | El `<h2>` principal ("Streaming, música Y Combos") se cambió a `<h1>` — es el único heading de nivel superior en esa página, no genera duplicado. |
| 2.4 | Metadatos con branding de la plataforma, no del negocio | `index.html` | `meta author` cambiado de "Lovable" a "Vortex Streaming". `twitter:site = "@Lovable"` eliminado (no hay cuenta de Twitter real del negocio; mejor omitirlo que fabricar una). `og:locale` cambiado de `es_ES` a `es_VE` (mercado real: Venezuela/bolívares). |
| 2.5 | Sin manejo de título/meta por ruta | `src/hooks/useSEO.ts` (nuevo) | Se creó un hook liviano (sin dependencias nuevas) que actualiza `document.title`, `meta description`, `og:title/description`, `twitter:title/description` y el `link canonical` en cada ruta. Aplicado en `src/pages/Index.tsx` (`/`), `src/pages/Catalog.tsx` (`/catalog`) y `src/pages/TermsPage.tsx` (`/terminos`), cada uno con título/descripción propios y relevantes a su contenido. **Nota:** esto ayuda a Google (que sí ejecuta JS), pero los crawlers de redes sociales (Facebook/Twitter/WhatsApp) no ejecutan JS, así que las previsualizaciones al compartir cualquier URL seguirán mostrando el `og:title`/`og:image` estático de la home — eso solo se resuelve con SSR (ver sección 3). |

## 3. Limitaciones estructurales (requieren rediseño, no son "bugs")

- **Sin URLs individuales por producto**: no existe ninguna ruta tipo `/catalog/:slug`. Cada producto (Netflix, Disney+, etc.) vive dentro de modales de React en `/catalog`, sin URL propia — no es indexable individualmente ni compartible con rich snippet de precio/producto.
- **SPA pura sin SSR/prerendering**: `vite.config.ts` no tiene `vite-plugin-ssr`, prerender ni adapters SSG. Todo el contenido de productos/precios se carga client-side desde Supabase después del JS. Googlebot moderno ejecuta JS pero con demora e indexación menos confiable que con contenido server-renderizado.

Estas dos combinadas explican por qué el sitemap solo tiene 3 URLs (`/`, `/catalog`, `/terminos`) — no es un descuido del script generador, es que no hay más URLs indexables que generar hoy.

## 4. Advertencias menores

- ~~Favicon no declarado explícitamente~~ ✅ corregido: se agregaron `<link rel="icon">` para `favicon.ico`/`favicon-32.png`/`favicon-16.png` en `index.html`.
- ~~`manifest.json` con descripción de "Panel administrativo"~~ ✅ corregido: ahora describe la tienda pública.
- ~~`og:locale es_ES`~~ ✅ corregido a `es_VE`.
- ~~Imágenes `og:image`/`twitter:image` en dominios de terceros~~ ✅ corregido: se generó `public/og-image.png` (1200×630, con el logo y branding reales del sitio, renderizado con Playwright a partir de un template HTML con los colores/tipografía exactos del proyecto) y se actualizaron `og:image`, `twitter:image` y el campo `image` del JSON-LD para apuntar a `https://vortex-streaming.lovable.app/og-image.png`. Se agregaron también `og:image:width`/`og:image:height`.
- Alt text vacío (`alt=""`) en imágenes dentro de modales de compra (`src/components/shop/ProductCard.tsx:745,957,1090`, `GamingTopupDialog.tsx:148,328`) — aceptable ahí porque el nombre va como texto adyacente, no se tocó.
- 270 usos de `any` en TypeScript — deuda técnica de tipado, no bugs activos, fuera de alcance de esta auditoría de indexación.
- 9 bloques `catch {}` vacíos alrededor de `localStorage` (`UpdateNotificationBanner.tsx`, `ProviderCostsSection.tsx`) — intencionales (proteger contra quota excedida / modo privado), no problemáticos.
- 20 warnings de `react-hooks/exhaustive-deps` en hooks de admin (`useSubscriptionsAdminData.ts:212,234,338`, `useAdminSubscriptions.ts:69`) — riesgo de stale closures, no crítico, fuera de alcance.

## 5. Lo que SÍ está bien (para no retrabajar)

- Rutas del router (`src/App.tsx`) vs. `routes.config.js` (`PUBLIC_PATHS`) vs. `robots.txt`: **perfectamente alineadas**. No hay rutas públicas fuera del sitemap ni rutas privadas sin bloquear.
- `sitemap.xml` se regenera automáticamente en `prebuild` (`package.json` → `"prebuild": "npm run generate:sitemap"`).
- `ServiceCard.tsx:59` tiene alt text descriptivo y bueno para las tarjetas de producto visibles en el catálogo.
- No hay H1 duplicados en ninguna página pública (`/` y `/terminos` están correctos).
- `tsc --noEmit` sin errores — el proyecto tipa limpio a nivel de compilación.

---

## Pendiente (no corregido en esta pasada)

1. **(Mayor esfuerzo) Rutas por producto + SSR/prerendering**: para indexar cada servicio individualmente y que las previsualizaciones de redes sociales muestren contenido específico por página, se necesita una URL propia por producto y algún mecanismo de renderizado en servidor o prerendering estático — esto es un cambio de arquitectura, no un fix puntual.
   - **Corrección importante de contexto**: el catálogo real (`StandaloneCatalog`) vive embebido en la home (`/`, sección `#catalogo` vía `CatalogVault`). La ruta `/catalog` renderiza el mismo componente por separado, pero el botón "Catálogo" del header (`src/components/Header.tsx:18-32,52`) navega a `/` con scroll a `#catalogo` — `/catalog` casi nunca se usa en la práctica (solo como fallback improbable). Es decir: **`/catalog` es una ruta duplicada/secundaria, no la ubicación canónica del catálogo.** Cualquier futura URL por producto debería colgar de `/` (o de un prefijo nuevo tipo `/producto/:slug`), no de `/catalog`. Pendiente de decidir con el usuario qué hacer con la ruta `/catalog` (¿eliminarla, dejarla como alias, o quitarla del sitemap ya que duplica contenido de la home?).
2. Deuda técnica general (270 `any`, warnings de `exhaustive-deps`) — no relacionada a indexación, se dejó fuera de esta pasada.

## Verificación realizada

- `npx tsc --noEmit` → sin errores tras los cambios.
- `npx eslint` sobre los archivos tocados → los hallazgos 1.2 y 1.3 ya no aparecen; solo quedan los `no-explicit-any` preexistentes fuera de alcance.
- `npm run build` → build de producción exitoso.
