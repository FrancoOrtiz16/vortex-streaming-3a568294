// Vortex Streaming — App shell service worker
const VERSION = 'vortex-v7';
const APP_SHELL_CACHE = `${VERSION}-shell`;
const STATIC_CACHE = `${VERSION}-static`;
const CATALOG_CACHE = `${VERSION}-catalog`;

const APP_SHELL = ['/', '/index.html', '/icons/icon.svg?v=2'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('vortex-v') && !key.startsWith(`${VERSION}-`))
        .map((k) => caches.delete(k)),
    );
    // Sin esto, una pestaña ya abierta sigue controlada por el Service
    // Worker VIEJO hasta el próximo reload/navegación — el nuevo se instala
    // en segundo plano pero no toma control de inmediato. Esto generó
    // confusión real durante el incidente del 2026-09-10 (una pestaña ya
    // abierta seguía sin el fix de timeout hasta abrir una nueva).
    await self.clients.claim();
  })());
});

const isSupabaseRequest = (url) =>
  url.hostname.endsWith('.supabase.co') || url.hostname.endsWith('.supabase.in');

// Storage (comprobantes de pago, avatares, etc.): archivos que pueden pesar
// varios MB y tardar más que una llamada REST/RPC típica en una conexión
// lenta. El timeout de 15s de SUPABASE_TIMEOUT_MS está pensado para JSON
// chico — aplicado acá también cortaba subidas que iban a buen puerto,
// mostrando "Error subiendo comprobante" aunque solo necesitaban más tiempo.
const isSupabaseStorageRequest = (url) =>
  isSupabaseRequest(url) && url.pathname.startsWith('/storage/v1/');

// Si Postgres tarda de más (ej. un lock), sin esto el fetch queda "pendiente"
// para siempre y toda la app se ve colgada — se corta y se devuelve 503 en
// vez de esperar indefinidamente.
const SUPABASE_TIMEOUT_MS = 15000;
const fetchWithTimeout = (request, ms) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(new Request(request, { signal: controller.signal })).finally(() => clearTimeout(timer));
};

// Catálogo público: tablas de solo lectura, iguales para cualquier
// visitante (sin filtro por usuario, sin credenciales/PII en las columnas
// que pide el front — ver servicesStore.ts/gamingProductsStore.ts). Cachear
// la respuesta acá es seguro porque es exactamente el mismo JSON que
// recibiría cualquier otro visitante anónimo.
const PUBLIC_CATALOG_TABLES = ['services', 'gaming_products', 'categories'];

const isPublicCatalogRequest = (request, url) =>
  request.method === 'GET' &&
  isSupabaseRequest(url) &&
  url.pathname.startsWith('/rest/v1/') &&
  PUBLIC_CATALOG_TABLES.includes(url.pathname.replace('/rest/v1/', ''));

const isStaticAsset = (url) => {
  if (url.origin !== self.location.origin) return false;
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    /\.(js|css|woff2?|ttf|otf|png|jpe?g|gif|svg|webp|ico)$/i.test(url.pathname)
  );
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Catálogo público (services/gaming_products/categories) → network-first,
  // pero si el backend no responde a tiempo se cae al último catálogo REAL
  // que sí cargó bien, en vez del 503 genérico o el catálogo hardcodeado de
  // respaldo del frontend. Esto es justo lo que hubiera mejorado la
  // experiencia durante el incidente del 2026-09-10: los visitantes habrían
  // seguido viendo precios y stock reales (aunque desactualizados unos
  // minutos) en vez de "no se pudo cargar el catálogo".
  if (isPublicCatalogRequest(request, url)) {
    event.respondWith((async () => {
      const cache = await caches.open(CATALOG_CACHE);
      try {
        const fresh = await fetchWithTimeout(request, SUPABASE_TIMEOUT_MS);
        if (fresh.ok) cache.put(request, fresh.clone()).catch(() => {});
        return fresh;
      } catch {
        const cached = await cache.match(request);
        return cached || new Response(JSON.stringify({ offline: true }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    })());
    return;
  }

  // Storage va ANTES del bloque de abajo a propósito: sin esto, matchea
  // isSupabaseRequest() (mismo hostname) y hereda el timeout de 15s pensado
  // para REST/RPC. Se deja pasar sin interceptar — el navegador la maneja
  // con su propio timeout de red, sin el corte artificial.
  if (isSupabaseStorageRequest(url)) {
    return;
  }

  // Supabase / API → network-first, con timeout. Va ANTES del filtro de GET
  // de más abajo a propósito: login, checkout y los RPC de stock son POST,
  // y son justo las llamadas que más urge no dejar colgadas para siempre si
  // el backend no responde (el incidente del 2026-09-10 mostró un POST de
  // refresh de sesión colgado 1,5 min hasta que Cloudflare lo cortó solo).
  if (isSupabaseRequest(url)) {
    event.respondWith(
      fetchWithTimeout(request, SUPABASE_TIMEOUT_MS).catch(
        () => new Response(JSON.stringify({ offline: true }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    return;
  }

  if (request.method !== 'GET') return;

  // HTML navigations → network-first with cached index.html fallback
  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request, { cache: 'no-store' });
        if (fresh.ok) {
          const cache = await caches.open(APP_SHELL_CACHE);
          cache.put('/index.html', fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch {
        const cache = await caches.open(APP_SHELL_CACHE);
        return (await cache.match('/index.html')) || Response.error();
      }
    })());
    return;
  }

  // manifest.json → network-first: si cambia el nombre/branding de la app
  // tiene que reflejarse enseguida, no quedar pegado en caché indefinidamente
  // (fue justo lo que pasó: el navegador siguió mostrando "Vortex Streaming
  // Admin" días después de haber corregido el archivo real).
  if (url.origin === self.location.origin && url.pathname === '/manifest.json') {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE);
      try {
        const fresh = await fetch(request);
        if (fresh.ok) cache.put(request, fresh.clone()).catch(() => {});
        return fresh;
      } catch {
        return (await cache.match(request)) || Response.error();
      }
    })());
    return;
  }

  // Static assets → cache-first
  if (isStaticAsset(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE);
      const hit = await cache.match(request);
      if (hit) return hit;
      try {
        const fresh = await fetch(request);
        if (fresh.ok) cache.put(request, fresh.clone()).catch(() => {});
        return fresh;
      } catch {
        return hit || Response.error();
      }
    })());
  }
});

// ── Web Push ────────────────────────────────────────────────
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Vortex Streaming', body: event.data ? event.data.text() : '' };
  }

  const title = data.title || 'Vortex Streaming';
  const options = {
    body: data.body || '',
    icon: '/icons/icon-192.png?v=2',
    badge: '/icons/icon-192.png?v=2',
    tag: data.tag || 'vortex-admin',
    renotify: true,
    requireInteraction: true,
    vibrate: [120, 60, 120],
    data: { url: data.url || '/admin-access' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/admin-access';

  event.waitUntil((async () => {
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of allClients) {
      if (client.url.includes(self.location.origin)) {
        await client.focus();
        client.navigate(new URL(target, self.location.origin).href).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(new URL(target, self.location.origin).href);
  })());
});