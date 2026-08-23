# Guía de Estilo Visual — Vortex Streaming

> Auditoría del sistema de diseño actual del repositorio. Documento de referencia para mantener consistencia visual y como base para un futuro rediseño o design system formal.
>
> **Nota:** el nombre real del producto en el código es **"Vortex Streaming"** (ver `index.html`, `public/manifest.json`, `src/assets/vortex-logo.png`). Tienda de cuentas de streaming (Netflix, Disney+, Max, Spotify, Paramount+, Prime Video, Crunchyroll) y recargas de juegos (Free Fire, PUBG, Mobile Legends, Roblox, Fortnite), con panel admin de inventario/stock/combos/revendedores.

---

## 1. Stack de estilos

- **Base:** Tailwind CSS 3.4.17 (`tailwind.config.ts`) + PostCSS/Autoprefixer.
- **Design system de componentes:** shadcn/ui (`components.json`, `baseColor: slate`, `cssVariables: true`) sobre Radix UI primitives, con `class-variance-authority` (cva) y `tailwind-merge`/`clsx` vía `cn()` (`src/lib/utils.ts`).
- **Plugins Tailwind:** `tailwindcss-animate`, `@tailwindcss/typography`.
- **CSS a mano complementario** (fuera de Tailwind, sistema propio de clases de marca):
  - `src/index.css` — tokens de diseño + landing page completa con clases custom (`.hdr`, `.pc`, `.frow`, `.tcard`, etc.)
  - `src/components/admin/admin.css` — sistema de diseño **paralelo y separado** para el panel admin.
  - `src/App.css` — boilerplate residual de Vite (código muerto, no usado por el layout real).
  - `src/index.css.backup` — snapshot antiguo residual, no es fuente de verdad.
- **Animación:** Framer Motion 12, con presets separados por dispositivo en `src/animations/desktop.ts` y `mobile.ts`.
- **Otros:** `recharts` (gráficos), `sonner` (toasts), `vaul` (drawers móviles), `embla-carousel-react`, `cmdk`, `react-day-picker`, `next-themes` (instalado pero sin uso activo — ver §10).
- **Iconos:** `lucide-react` (única librería de iconos del proyecto).
- **Origen del proyecto:** generado/editado con **Lovable** (`.lovable/`, `lovable-tagger`, dominio `vortex-streaming.lovable.app`, `<meta name="author" content="Lovable">`).

---

## 2. Paleta de colores

El sitio es **dark-mode-only**: toda la paleta vive fija en `:root` (`src/index.css`). `darkMode: ["class"]` está configurado en Tailwind pero no hay theme claro implementado ni toggle activo.

### 2.1 Tokens base (shadcn — HSL crudo, consumido como `hsl(var(--x))`)

| Token | Valor HSL | Uso |
|---|---|---|
| `--background` | `222 47% 3%` | Fondo general de la app |
| `--foreground` | `220 10% 92%` | Texto principal |
| `--card` | `220 18% 12%` | Fondo de tarjetas |
| `--popover` | `220 18% 14%` | Fondo de popovers/menús |
| `--primary` | `218 100% 55%` | Azul de marca / acciones principales |
| `--primary-foreground` | `0 0% 100%` | Texto sobre primary |
| `--secondary` | `220 15% 18%` | Superficies secundarias |
| `--muted` | `220 15% 16%` | Fondos apagados |
| `--muted-foreground` | `220 10% 55%` | Texto secundario |
| `--accent` | `42 70% 55%` | Dorado — acento premium |
| `--destructive` | `0 72% 51%` | Rojo de error/eliminar |
| `--border` / `--input` | `220 15% 20%` | Bordes y controles |
| `--ring` | `210 100% 55%` | Anillo de foco |

**Sidebar:** fondo `#07070f`, foreground `rgba(255,255,255,0.85)`, border `rgba(255,255,255,0.08)`, ring `#1a6fff`.

### 2.2 Superficies semánticas por zona de la app

| Variable | Valor | Zona |
|---|---|---|
| `--color-bg` | `#030303` | Canvas del `<body>` |
| `--color-bg-app` | `hsl(222 47% 3%)` | Shell de página |
| `--color-surface-card` | `hsl(220 18% 12%)` | Tarjetas |
| `--color-surface-elevated` | `hsl(220 18% 16%)` | Elementos elevados |
| `--color-surface-panel` | `#101216` | Paneles de datos (admin) |
| `--color-surface-sunken` | `#0F172A` | Bloques de métricas inset |
| `--color-surface-banner` | `#111111` | Banner del catálogo |
| `--color-surface-night` | `#07070f` | Sidebar / chrome profundo |
| `--color-surface-modal` | `#0d0d1a` | Diálogos |
| `--color-surface-reseller` | `#0f1116` | Vistas de revendedor |
| `--color-surface-reseller-row` | `#0b1220` | Filas de tabla reseller |
| `--color-surface-reseller-inset` | `#0c1726` | Insets reseller |
| `--color-surface-combo` | `#0d1420` | Vistas de combos |

### 2.3 Texto

| Variable | Valor |
|---|---|
| `--text-primary` | `hsl(220 10% 92%)` |
| `--text-strong` | `#ffffff` |
| `--text-muted` | `hsl(220 10% 55%)` |
| `--text-subtle` | `rgba(255,255,255,0.45)` |
| `--text-hint` | `rgba(255,255,255,0.25)` |
| `--text-on-primary` | `#ffffff` |

### 2.4 Bordes

| Variable | Valor |
|---|---|
| `--color-border` | `hsl(220 15% 20%)` |
| `--color-border-tertiary` | `rgba(255,255,255,0.12)` |
| `--color-border-hairline` | `rgba(255,255,255,0.06)` |
| `--color-border-soft` | `rgba(255,255,255,0.1)` |

### 2.5 Marca / acentos

| Variable | Valor |
|---|---|
| `--color-primary` | `hsl(218 100% 55%)` |
| `--color-primary-hex` | `#1a6fff` (mismo azul, representación hex — ver inconsistencia §10.2) |
| `--color-primary-hover` | `#155edb` |
| `--color-neon` | `hsl(210 100% 55%)` |
| `--color-neon-glow` | `hsl(210 100% 65%)` |
| `--color-blue-500` | `#3b82f6` |
| `--color-blue-400` | `#60a5fa` |
| `--color-blue-200` | `#bfdbfe` |
| `--color-gold` | `hsl(42 70% 55%)` |
| `--color-gold-soft` | `hsl(42 50% 45%)` |

### 2.6 Semánticos de estado

| Estado | Variables | Valores |
|---|---|---|
| Éxito | `--color-success` / `-soft` / `-mint` | `#22c55e` / `#4ade80` / `#5dcaa5` |
| Advertencia | `--color-warning` / `-soft` / `-cream` | `#f59e0b` / `#fbbf24` / `#ffc966` |
| Peligro | `--color-danger` / `-soft` | `hsl(0 72% 51%)` / `#f87171` |
| Otros | `--color-purple` / `-soft`, `--color-reseller` | `#8b5cf6` / `#a78bfa`, `#a855f7` (exclusivo de "PRECIO RESELLER") |

**Chips de estado (admin)** — fondos translúcidos al 12%: success `rgba(34,197,94,.12)`, warning `rgba(245,158,11,.12)`, info `rgba(26,111,255,.12)`, danger `rgba(239,68,68,.12)`, neutral `rgba(255,255,255,.06)`.

### 2.7 Gradientes

- Neón: `linear-gradient(135deg, hsl(210 100% 55%), hsl(210 100% 65%))`
- Oro: `linear-gradient(135deg, hsl(42 70% 55%), hsl(42 50% 45%))`
- KPI: azul `#0f1f3a→#14284a`, verde `#0f2a1a→#133620`, ámbar `#332411→#3d2b12`, morado `#241536→#2c1a42`, rojo `#331013→#401518`

### 2.8 Colores de marca por servicio (`src/lib/serviceStyles.ts`)

| Servicio | Acento | Fondo (gradiente) | Borde |
|---|---|---|---|
| Netflix | `#e50914` | `#1a0000→#2d0000→#1a0000` | `rgba(229,9,20,.3)` |
| Disney+ | `#0063e5` | `#000b2e→#001a6e→#000b2e` | `rgba(0,99,229,.3)` |
| Max | `#5822b4` | `#0a0018→#1a0045→#0a0018` | `rgba(88,34,180,.3)` |
| Paramount+ | `#0066cc` | `#000d1a→#00224d→#000d1a` | `rgba(0,102,204,.3)` |
| Spotify | `#1db954` | `#001a09→#003314→#001a09` | `rgba(29,185,84,.3)` |
| Prime Video | `#00a8e0` | `#001020→#002040→#001020` | `rgba(0,168,224,.3)` |
| Crunchyroll | `#f47521` | `#1a0800→#3d1500→#1a0800` | `rgba(244,117,33,.3)` |
| Free Fire | `#ff6600` | `#1a0a00→#3d1f00→#1a0a00` | `rgba(255,102,0,.3)` |
| Mobile Legends | `#cc0000` | `#1a0000→#400000→#1a0000` | `rgba(204,0,0,.3)` |
| Roblox | `#ff0000` | `#0d0d0d→#1a1a1a→#0d0d0d` | `rgba(255,0,0,.3)` |
| PUBG | `#f5c518` | `#0d0d00→#1a1a00→#0d0d00` | `rgba(245,197,24,.3)` |
| Fortnite | `#00d4ff` | `#000d1a→#001433→#000d1a` | `rgba(0,212,255,.3)` |
| Default / combos | `#1a6fff` | `#07070f→#0d0d1a→#07070f` | `rgba(26,111,255,.3)` |

### 2.9 Sistema de color del panel admin (`admin.css`)

| Variable | Valor |
|---|---|
| `--admin-bg` | `#050508` (⚠️ en `index.css` el mismo nombre vale `#07070f` — ver §10.1) |
| `--admin-chrome` | `#08080d` |
| `--admin-surface` / `-surface2` | `#0d0d12` / `#0a0a0f` |
| `--admin-border` / `-border2` | `rgba(255,255,255,.07)` / `rgba(255,255,255,.12)` |
| `--admin-text` / `-muted` / `-hint` | `#ffffff` / `rgba(255,255,255,.45)` / `rgba(255,255,255,.25)` |
| `--admin-blue` (acción primaria) | `#1a6fff` |
| `--admin-green` (dinero a favor) | `#22c55e` |
| `--admin-amber` (requiere tu acción) | `#f59e0b` |
| `--admin-red` (costo/destructivo) | `#ef4444` |
| `--admin-purple` (reseller) | `#a855f7` |

### 2.10 Fondo ambiental y overlays

- `<body>`: tres radiales superpuestos — `rgba(255,255,255,.05)`, `rgba(59,130,246,.08)`, `rgba(255,255,255,.02)`.
- Overlays: `--overlay-scrim: rgba(0,0,0,.7)`, `--overlay-scrim-strong: rgba(0,0,0,.78)`.

### 2.11 Resumen de identidad cromática

Fondo casi negro (`#030303`–`#07070f`) · **azul eléctrico `#1a6fff`** como color primario/"neón" · **dorado `hsl(42 70% 55%)`** como acento premium secundario · verde `#22c55e` (éxito/dinero) · ámbar `#f59e0b` (advertencia/pendiente) · rojo `#ef4444`/`#f87171` (peligro/costo) · morado `#a855f7` reservado exclusivamente para "reseller".

---

## 3. Tipografía

- **Fuentes** (Google Fonts, precargadas en `index.html`):
  - **Space Grotesk** (300/400/500/600/700) — display: headings, precios, marca, KPIs.
  - **Inter** (300/400/500/600) — body/UI.
  - Monoespaciada de sistema (`ui-monospace, SFMono-Regular, Menlo, monospace`) — solo credenciales y cifras de ganancia.
- **Escala fluida** (Tailwind `fontSize`, con `clamp()`):

  | Token | Clamp |
  |---|---|
  | xs | `clamp(0.625rem, 1.5vw, 0.75rem)` |
  | sm | `clamp(0.75rem, 2vw, 0.875rem)` |
  | base | `clamp(0.875rem, 2.5vw, 1rem)` |
  | lg | `clamp(1rem, 3vw, 1.25rem)` |
  | xl | `clamp(1.25rem, 4vw, 1.5rem)` |
  | 2xl | `clamp(1.5rem, 5vw, 1.875rem)` |
  | 3xl | `clamp(1.875rem, 6vw, 2.25rem)` |
  | 4xl | `clamp(2.25rem, 7vw, 2.75rem)` |
  | 5xl | `clamp(2.75rem, 8vw, 3.75rem)` |

- **Panel admin** (tamaños fijos, no fluidos, por densidad): label `11px`, body `13px`, title `15px`; específicos: nav `12.5px`, botón `11.5px`, encabezado de tabla `10px`, celda `12px`, valor KPI documentado `20px` (real en CSS: `26px`, ver §10.4).
- **Line-heights:** heading `1.2`, body `1.5`.
- **Tracking (letter-spacing)** para micro-etiquetas uppercase ("eyebrow"): `0.1em` (widest), `0.2em` (eyebrow), `0.3em` (eyebrow-loose), `0.35em` (eyebrow-xloose).
- **Pesos:** de `300` (light) a `700` (bold); headings por defecto en `600` (semibold).
- **Cifras tabulares:** `.tnum { font-variant-numeric: tabular-nums }` para alinear columnas de KPIs/precios.
- **Detalle de marca:** el wordmark del header usa `font-style: italic` explícito.

---

## 4. Espaciado y layout

- **Breakpoints custom** (`tailwind.config.ts`): `2xs: 320px`, `xs: 375px`, `sm: 640px`, `md: 768px`, `lg: 1024px`, `xl: 1280px`, `2xl: 1536px` (los cuatro últimos coinciden con Tailwind default; `2xs`/`xs` son extensión propia).
- **Contenedor Tailwind:** centrado, `padding: 2rem`, `screens['2xl']: 1400px`.
- **Anchos máximos custom:** `--container-max: 1400px`, `--container-catalog: 1480px`, `--container-dashboard: 896px`, `--container-cart: 672px`, `--container-auth: 448px`.
- **Espaciado fluido:** `xs: clamp(0.25rem,1vw,0.5rem)` … `xl: clamp(2rem,5vw,2.5rem)`.
- **Espaciado fijo (general):** `--space-1: 4px` … `--space-9: 24px`.
- **Espaciado fijo admin** (escala corta: "6/10/14/20/28, nada entre medio"): `--admin-space-1: 6px` … `--admin-space-5: 28px`.
- **Alturas de chrome** (⚠️ variables documentadas no coinciden con CSS real, ver §10.4): header `56px`/`64px` documentado vs. `68px`/`60px`/`58px` real; admin topbar `50px` documentado vs. `52px` real; admin sidebar `210px` documentado vs. `216px` real.
- **Patrones grid/flex habituales** (clases utilitarias custom en `index.css`):
  - `.grid4` → `repeat(4,1fr)`, `.grid3` → `repeat(3,1fr)`
  - `.cards` (catálogo) → `repeat(auto-fill, minmax(232px,1fr))`; variante `.dense` → `minmax(198px,1fr)`
  - `.two` (cart/checkout) → `1fr 372px`
  - `.admin-kpi-grid` → `repeat(4,1fr)`, colapsa a `repeat(2,1fr)` en móvil
  - Responsive manejado con media queries manuales (`768px`, `640px`, `480px`) más que utilidades responsive de Tailwind.

---

## 5. Componentes UI

### 5.1 shadcn/ui genéricos (`src/components/ui/*.tsx`, 39 archivos)

`accordion, alert, alert-dialog, aspect-ratio, avatar, badge, breadcrumb, button, calendar, card, carousel, chart, checkbox, collapsible, command, context-menu, dialog, drawer, dropdown-menu, form, hover-card, input, input-otp, label, menubar, navigation-menu, pagination, popover, progress, radio-group, resizable, scroll-area, select, separator, sheet, sidebar, skeleton, slider, sonner, switch, table, tabs, textarea, toast, toaster, toggle, toggle-group, tooltip`

- **Botones:** variantes `default` (azul), `destructive`, `outline`, `secondary`, `ghost`, `link`; tamaños `sm/default/lg/icon`. Radio `rounded-md` (10px). Estados: hover `bg-primary/90`, focus `ring-2 ring-ring ring-offset-2`, disabled `opacity-50`.
- **Cards:** `rounded-lg border bg-card shadow-sm`, header `p-6`, título `text-2xl font-semibold tracking-tight`.
- **Badges:** `rounded-full` (pill), variantes `default/secondary/destructive/outline`, `text-xs font-semibold`.
- **Inputs:** `h-10 rounded-md border border-input bg-background`, focus `ring-2 ring-ring ring-offset-2`.
- **Radio base:** `--radius: 0.75rem` (12px), derivados sm (8px) / md (10px) / lg (12px).

### 5.2 Componentes "de marca" custom (clases CSS en `index.css`)

- `.glass` — panel de vidrio: `hsla(220 18% 14% / .6)`, `backdrop-filter: blur(20px)`, borde `1px solid hsla(220 15% 22% / .4)`, sombra doble. En `<768px` se desactiva el blur por performance (fondo sólido `hsla(220 18% 14% / .9)`).
- `.neon-text` / `.gold-text` — glow azul con `text-shadow` / color dorado plano.
- `.gradient-neon` / `.gradient-gold` — fondos de gradiente de marca.
- `.eyebrow` — micro-etiqueta uppercase, 11px, tracking 0.2em.
- `.pc` (product card) — radio 16px, borde 1px coloreado por servicio, franja superior `.rail` de 2px, badge pill con gradiente neón.
- `.frow` (fila de sidebar) — ícono `.mark` 38×38px, radio 11px, hover azul.
- `.tcard`/`.step`/`.feat` — tiles con radio 16–24px, fondos translúcidos, bordes hairline.
- Botones de marca: `.addbtn` (pill 36px alto, radio 11px, fondo blanco translúcido 10%, estado `.done` verde), `.fchip`/`.devtog` (pills radio 9999px).
- **Radios documentados centralmente:** card `16px`, panel `24px`, pill `9999px` — vs. chrome admin deliberadamente ajustado a `6–10px` por densidad (`--radius-admin-btn: 6px`, `-nav: 7px`, `-card: 8px`, `-table: 10px`, `-icon-btn: 5px`).
- **Sombras/glow:** sin escala tradicional de `box-shadow`; la profundidad viene de fills translúcidos + bordes hairline + glows de color (`--glass-shadow`, `--glow-neon-text`, `--glow-neon-border`, `--glow-filter-active`, `--glow-whatsapp`, `--shadow-panel`, `--shadow-sheet`, `--shadow-dialog`).

### 5.3 Sistema paralelo del panel admin (`admin.css`)

Registro de densidad distinto (documentado en el propio archivo): chrome más oscuro, hairlines de 0.5px, tipo de 10–13px, radios de 6–10px.

- `.admin-sidebar` (216px, colapsable), `.admin-topbar` (52px)
- `.admin-btn` (radio 6px; `.primary` en azul admin)
- `.admin-card`/`.kpis` (tiles neutros — "la profundidad viene del step de superficie, nunca de un tinte por tono")
- `.admin-table-card` (header sticky, acciones `.acts` reveal on hover/focus)
- `.status-chip` (5 variantes, fondo 12% opacidad)
- `.icon-btn` (26×26px)
- `.fchip` (filtro pill, azul solo si activo)
- `.admin-drawer` (420px, reemplaza modales centrados para edición de registros)
- `.fs` (bloque de formulario: header uppercase + grid de 2 columnas)
- Responsive propio (`767px`): tablas → tarjetas apiladas (`data-l` para labels), bottom nav fijo de 4 destinos, KPI grid a 2 columnas.

---

## 6. Iconografía

- **`lucide-react`** (v0.462.0) — única librería de iconos del proyecto, usada en 96 archivos `.tsx`. No hay uso de `react-icons`, Heroicons ni sistema de SVGs custom (solo `placeholder.svg` e `icons/icon.svg` para PWA).
- Ejemplo (`AdminSidebar.tsx`): `Users, BarChart3, CreditCard, DollarSign, LogOut, Shield, CalendarClock, Boxes, Tag, Settings, MessageSquareText, BadgePercent, Gamepad2, ClipboardList, Warehouse, Layers, Activity, ShoppingCart`.

---

## 7. Branding

| Elemento | Valor |
|---|---|
| Nombre de marca | Vortex Streaming (PWA short name: "Vortex") |
| Logo | `src/assets/vortex-logo.png` — 30×30px en header (radio 8px), 32×32px en sidebar admin (fondo `#1a1a1a`) |
| Favicon | `favicon.ico`, `favicon-16.png`, `favicon-32.png`, `apple-touch-icon.png` (180×180) |
| Manifest PWA | name: "Vortex Streaming Admin", short_name: "Vortex", background/theme color: `#030712`, display: standalone, orientation: portrait-primary |
| Meta theme-color (`index.html`) | `#030712` |
| Título | "Vortex Streaming \| Cuentas de Streaming Accesibles y Seguras" |
| SEO/JSON-LD | tipo `Store` (schema.org), dominio canónico `vortex-streaming.lovable.app` |
| Autoría | `<meta name="author" content="Lovable">` |

---

## 8. Animaciones y transiciones

- **Keyframes Tailwind:** `accordion-down/up` (0.2s ease-out), `float` (3s ease-in-out infinite, -6px en Y), `pulse-neon` (2s, opacidad 1↔0.7), `drift` (28s ease-in-out infinite alternate), `shimmer` (2s linear infinite).
- **Duraciones estándar:** `--duration-fast: 150ms`, `--duration-base: 300ms`, `--duration-smooth: 500ms`.
- **Easing:**
  - `--ease-smooth: cubic-bezier(0.34, 1.56, 0.64, 1)` (con rebote)
  - `--ease-bounce: cubic-bezier(0.68, -0.55, 0.265, 1.55)`
  - `--admin-ease-drawer: cubic-bezier(.22,.8,.3,1)` (drawer admin: 180ms collapse, 220ms overlay, 130ms color)
- **Micro-interacciones:** `--press-scale: 0.95`, `--hover-lift: translateY(-6px)`, `--enter-offset-y: 30px`, `--enter-offset-x: 8px`, `--enter-stagger: 0.08s`.
- **Framer Motion** (`src/animations/desktop.ts` / `mobile.ts`, presets por dispositivo): fadeIn 0.32s (`[0.25,0.46,0.45,0.94]`), slideDown/Up/Right, scaleIn, stagger 0.09s; product card con spring (`stiffness:110, damping:16`); modal (`stiffness:300`); dropdown (`stiffness:480`); toast deslizante desde x:400.
- **Accesibilidad:** `prefers-reduced-motion: reduce` colapsa todas las animaciones a `0.01ms`.
- **Scrollbar custom:** 8px, thumb `--color-border` → `--color-primary` en hover.

---

## 9. Estructura de páginas

Rutas (`src/pages/`): `Index`, `Catalog`, `CartPage`, `AuthPage`, `ClientDashboard`, `ResellerDashboard`, `ResellerPriceComparison`, `Profile`, `AdminAccess`, `TermsPage`, `NotFound`. React Router v6 con `lazy()` para todo excepto `Index`.

- **Header público:** sticky, altura 68px desktop / 60px @480px / 58px mobile; fondo `rgba(6,7,12,.82)` + `backdrop-filter: blur(20px)`. Logo + wordmark ("VORTEX" blanco + "STREAMING" en `.neon-text` itálica), nav horizontal (se oculta bajo 1180px), widget "tasa del día" (verde), carrito.
- **Landing:** hero con `.wrap` (max-width 1480px), fondos radiales ambientales, sección de prueba social `.proof`, grid de features, pasos numerados `.step`, banda de catálogo con toolbar sticky (top:68px) + chips de filtro, grid `.cards` de productos.
- **Catálogo:** grid `.pc` con skin por servicio (color real de marca), franja de acento, badges de descuento, selector de variantes, botón "agregar".
- **Cart/Checkout:** layout dos columnas `.two` (1fr / 372px), líneas de producto, stepper de progreso con círculos numerados, zona de drop de comprobante (borde discontinuo).
- **Dashboards cliente/reseller:** clases Tailwind directas (`min-h-screen flex flex-col`, `container mx-auto max-w-4xl`), fondo con "aurora blobs", diálogos `glass border border-primary/20 sm:rounded-2xl backdrop-blur-2xl`.
- **Panel admin:** sidebar fijo 216px (secciones: General — Ventas/Suscripciones/Usuarios/Comentarios; Catálogo — Inventario/Categorías/Costos de Proveedor/Stock/Stock de Combos/Precios de Revendedores/Pagos), topbar 52px con buscador, KPI grid de 4 columnas, tablas con acciones reveal-on-hover, drawer lateral 420px para editar registros, bottom-nav fijo en móvil (<768px) con 4 destinos y badges ámbar.
- **Curiosidad:** simulador de marco de teléfono integrado en el propio sitio (`.devtog`/`.stage`/`.phone`, 392px, radio 44px) para previsualizar el layout mobile.

---

## 10. Inconsistencias detectadas

1. **`--admin-bg` con dos valores distintos** según el archivo: `#07070f` en `index.css` vs. `#050508` en `admin.css` (fuente real que consume el panel admin). El orden de importación decide cuál gana — riesgo de que un cambio en un archivo no se refleje visualmente.
2. **Mismo azul de marca en dos sistemas de unidades:** `hsl(218 100% 55%)` (consumido por shadcn/Tailwind) vs. `#1a6fff` hex hardcodeado directamente en **29 ocurrencias** fuera de `index.css` (`style={{color:'#1a6fff'}}`, `bg-[#1a6fff]`). Un rebrand futuro requeriría tocar decenas de archivos en vez de solo la variable.
3. **Mismo color hardcodeado en mayúsculas y minúsculas mezcladas:** `#3B82F6` (24×) vs `#3b82f6` (3×); `#22C55E` (20×) vs `#22c55e` (7×); `#F59E0B` (19×) vs variantes de `#EF4444` (14×). Sugiere ausencia de linting de estilo (stylelint) que normalice el formato.
4. **Variables "documentadas" desincronizadas del CSS real:** `--header-height: 56px/64px` (doc) vs. `68px/60px/58px` (real); `--admin-topbar-height: 50px` (doc) vs. `52px` (real); `--admin-sidebar-width: 210px` (doc) vs. `216px` (real). Estas variables son descriptivas, no funcionales — ya desactualizadas.
5. **`--admin-kpi-value: 20px`** (documentado) vs. `.kpi-value { font-size: 26px }` (real) — mismo patrón de desincronización.
6. **Mezcla de sistemas dentro del mismo componente:** clases Tailwind estándar (`text-amber-400`, `bg-slate-950/80`) conviven con clases de marca (`.glass`, `.neon-text`) y estilos inline ad-hoc (ej. dorado `rgba(224,181,92,.18)` en el widget de "tasa" del Header, que no corresponde a ningún token `--gold` definido).
7. **CSS muerto/residual:** `src/App.css` (boilerplate de Vite sin uso real) y `src/index.css.backup` (snapshot congelado) — limpiar para evitar confusión sobre la fuente de verdad.
8. **Unidades de borde mixtas:** admin usa sistemáticamente `0.5px` (hairlines) mientras el resto de la app usa `1px` como estándar. Intencional por densidad, pero rompe convención y puede no renderizarse bien según `devicePixelRatio`.
9. **Tres formatos de color para el mismo propósito:** HSL crudo (`220 47% 3%`), hex (`#1a6fff`) y `rgba()`/`hsla()` coexisten sin alias único — buscar "todos los usos de un color" requiere grep en 3 formatos distintos.
10. **`theme-color` inconsistente:** `index.html`/`manifest.json` declaran `#030712`, pero `--color-bg` real es `#030303` — dos "negros de marca" ligeramente distintos y no unificados (uno con tinte azul HSL, otro negro puro).
11. **`next-themes` instalado pero sin uso:** no existe `ThemeProvider`, toggle de tema, ni bloque `.light`/`[data-theme]` alternativo, pese a que `darkMode: ["class"]` está declarado en Tailwind. Dependencia vestigial o funcionalidad pendiente.

---

## 11. Recomendaciones rápidas

- Unificar `--admin-bg` (y demás tokens duplicados) en un único archivo fuente y hacer que el otro lo importe/referencie.
- Reemplazar los 29 usos hardcodeados de `#1a6fff` por `var(--color-primary-hex)` o la utilidad Tailwind del token.
- Agregar stylelint (o una regla de ESLint) que fuerce minúsculas en hex y bloquee colores fuera de la paleta.
- Actualizar (o eliminar) las variables "documentadas" que no coinciden con el CSS real (`--header-height`, `--admin-topbar-height`, `--admin-sidebar-width`, `--admin-kpi-value`) para que dejen de inducir a error.
- Eliminar `src/App.css` y `src/index.css.backup` si están confirmados como no usados.
- Decidir si `next-themes` se implementa (theme claro real) o se remueve como dependencia.
