## Goal

Two independent workstreams:
1. Make every admin panel usable on 375px phones without breaking the current desktop layout.
2. Turn the app into an installable PWA (Android + desktop) with an install banner.

No business logic (`orderService`, `durationManager`, `subscriptionManager`, `cartStore`, RLS, auth) will be touched.

---

## Part 1 — Mobile responsiveness

Approach: mobile-first Tailwind. Default styles = phone (375px+). Add `sm: md: lg:` breakpoints to restore current desktop appearance. No component rewrites — only class changes plus a small "card view on mobile / table on desktop" pattern where tables exist.

### Sidebar → mobile drawer (`AdminSidebar.tsx` + `AdminDashboard.tsx`)
- Wrap admin shell in shadcn `SidebarProvider` + `Sidebar collapsible="offcanvas"`.
- Desktop (`lg:` and up): sidebar always visible, current look preserved.
- Mobile: hidden by default, opens as slide-in drawer via a `SidebarTrigger` (hamburger) in a new sticky top bar. Active tab highlighted via `isActive`.
- No route or state changes — just presentation.

### Tables → responsive cards
Affected files: `AdminSubscriptionsNew.tsx`, `UsersSection.tsx`, `UserSubscriptionGroupComponent.tsx`, `ServiceRow.tsx`, `SalesSection.tsx`, `PaymentsSection.tsx`.

Pattern per table:
```
<div className="hidden md:block"> {/* existing table */} </div>
<div className="md:hidden space-y-3"> {/* stacked card per row */} </div>
```
Each mobile card shows the same fields stacked (label + value) and the same action buttons full-width or in a compact row. The Expand/Accordion in `UsersSection` keeps its existing state logic; only class names change so the accordion body flows vertically on mobile.

### Forms & modals
`EditSubscriptionModal`, `ManualSubscriptionModal`, `SettingsSection`, `CategoriesSection`, `ProductsSection`, `InventorySection`, `ProviderCostsSection`, `ProviderAccountsSection`, `ComboServiceManager`:
- Input grids: `grid-cols-1 md:grid-cols-2` (currently mostly `grid-cols-2`).
- Dialogs: add `max-h-[100dvh] md:max-h-[90vh] w-full md:w-auto` and inner `overflow-y-auto` region so the modal fills the phone and scrolls internally.
- Primary actions: `w-full md:w-auto`.

### KPI / stat cards
`SalesSection`, `AdminDashboard` header stats: `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`. Reduce heading sizes with `text-2xl md:text-3xl` so numbers stay readable at 375px.

---

## Part 2 — PWA

The user asked for a hand-rolled service worker with cache-first for static + network-first for Supabase, plus an install banner. Lovable's PWA guidance normally routes offline through `vite-plugin-pwa`, but the user has specified the exact strategy, so I'll implement it directly with a guarded registration so it never runs inside the Lovable preview iframe.

### `public/manifest.json`
Fields exactly as specified (`name`, `short_name`, `description`, `start_url`, `display: standalone`, `background_color`/`theme_color: #030712`, `orientation: portrait-primary`, icons 192 + 512). Icons: two SVG-based PNG icons generated from the existing brand mark and saved to `public/icons/`.

### `index.html`
Add:
- `<link rel="manifest" href="/manifest.json">`
- `<meta name="theme-color" content="#030712">`
- `<meta name="apple-mobile-web-app-capable" content="yes">`
- `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`
- `<meta name="mobile-web-app-capable" content="yes">`
- `<link rel="apple-touch-icon" href="/icons/icon-192.png">`

### Service worker: `public/sw.js`
- Precache `/`, `/index.html`, `/manifest.json` on install.
- `fetch` handler:
  - Requests to `*.supabase.co` (or the configured Supabase URL) → **network-first**, no cache fallback for POST/PUT/DELETE.
  - Same-origin GETs for static assets (`/assets/*`, images, fonts, manifest) → **cache-first**, populate on miss.
  - HTML navigations → network-first with cached `index.html` fallback (avoids stale-shell white screen).
- `activate` cleans old caches by version string.

### Registration wrapper `src/lib/registerServiceWorker.ts`
Registers `/sw.js` only when **all** are true:
- `import.meta.env.PROD`
- Not inside an iframe
- Hostname is not `*.lovableproject.com`, `*.lovableproject-dev.com`, `*.beta.lovable.dev`, and does not start with `id-preview--` / `preview--`
- URL doesn't include `?sw=off`

In any refused context, it unregisters any existing `/sw.js` registration. Called from `src/main.tsx` after render.

### Install banner `src/components/InstallPWABanner.tsx`
- Listens for `beforeinstallprompt`, stashes the event, shows a small top banner inside `AdminDashboard` only.
- Hidden when `window.matchMedia('(display-mode: standalone)').matches` is true.
- Hidden permanently once dismissed (`localStorage['vortex_pwa_dismissed'] = '1'`).
- "Instalar" button calls `prompt()` on the saved event; "X" dismisses.
- Rendered only inside `AdminDashboard.tsx` per the user's wording ("at the top of the admin dashboard").

---

## Files touched

Presentation-only edits (Tailwind classes / structural wrappers):
- `src/pages/AdminDashboard.tsx`
- `src/components/admin/AdminSidebar.tsx`
- `src/components/admin/AdminSubscriptionsNew.tsx`
- `src/components/admin/UsersSection.tsx`
- `src/components/admin/UserSubscriptionGroupComponent.tsx`
- `src/components/admin/ServiceRow.tsx`
- `src/components/admin/SalesSection.tsx`
- `src/components/admin/PaymentsSection.tsx`
- `src/components/admin/SettingsSection.tsx`
- `src/components/admin/EditSubscriptionModal.tsx`
- `src/components/admin/ManualSubscriptionModal.tsx`
- `src/components/admin/CategoriesSection.tsx`
- `src/components/admin/ProductsSection.tsx`
- `src/components/admin/InventorySection.tsx`
- `src/components/admin/ProviderCostsSection.tsx`
- `src/components/admin/ProviderAccountsSection.tsx`
- `src/components/admin/ComboServiceManager.tsx`

PWA new/edited:
- `public/manifest.json` (new)
- `public/icons/icon-192.png`, `public/icons/icon-512.png` (new, generated)
- `public/sw.js` (rewritten as app-shell worker — currently a stub)
- `index.html` (head tags)
- `src/lib/registerServiceWorker.ts` (new)
- `src/main.tsx` (call the register wrapper)
- `src/components/InstallPWABanner.tsx` (new)
- `src/pages/AdminDashboard.tsx` (mount banner)

Explicitly untouched: `orderService.ts`, `durationManager.ts`, `subscriptionManager.ts`, `cartStore.ts`, any RLS/SQL, auth flow, Supabase client.

---

## Notes for the user

- Install prompt shows only after Chrome/Edge decides your visit qualifies (usually a second load). It won't appear inside the Lovable editor preview iframe by design.
- Offline behavior activates only on the published site — never inside the editor — so you won't see cache effects while building.
- iOS installs from Safari's "Add to Home Screen"; there's no `beforeinstallprompt` on iOS, so the banner button won't appear there.

Approve and I'll implement everything above.
