import fs from 'fs';
import path from 'path';
import type { Plugin } from 'vite';
import { GAME_LANDINGS, type GameLanding } from '../data/gameLandings';
import { GAMING_SEO, HOME_SEO, TERMS_SEO, type SeoPage } from '../data/seoPages';
import { SITE_URL } from '../../routes.config.js';

/**
 * HTML propio para cada página pública (SEO).
 *
 * La web es una SPA: sin esto, todas las rutas devuelven el mismo index.html
 * y Google ve el mismo título, la misma descripción y un <div id="root">
 * vacío hasta que ejecuta el JavaScript (cosa que hace tarde o nunca en
 * páginas nuevas). Al terminar el build se escribe dist/<ruta>/index.html
 * con su título, descripción, canonical, datos estructurados y el texto de
 * la página dentro de #root. React lo reemplaza al arrancar (createRoot) y,
 * mientras tanto, la pantalla de carga lo tapa, así que el usuario no lo ve.
 * Sus JSON-LD (class="vx-seo-ld") los quita main.tsx al arrancar: desde ahí
 * cada página pone los suyos con useJsonLd, así no quedan datos de otra
 * página al navegar dentro de la web.
 *
 * Los textos salen de src/data/seoPages.ts y src/data/gameLandings.ts, los
 * mismos que usan las páginas en React.
 *
 * Regla del proyecto: ningún texto indexable dice "streaming". El build
 * falla si aparece en el HTML que se genera acá (fuera de la URL del
 * dominio y de las rutas de archivos).
 */

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const jsonLd = (data: unknown) =>
  `<script type="application/ld+json" class="vx-seo-ld">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

const breadcrumb = (items: { name: string; path: string }[]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: it.name,
    item: `${SITE_URL}${it.path}`,
  })),
});

const faqPage = (faqs: { q: string; a: string }[]) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faqs.map((f) => ({
    '@type': 'Question',
    name: f.q,
    acceptedAnswer: { '@type': 'Answer', text: f.a },
  })),
});

const gameLinks = (exclude?: string) =>
  `<ul>${GAME_LANDINGS.filter((g) => g.slug !== exclude)
    .map((g) => `<li><a href="/gaming/${g.slug}">${esc(g.h1)}</a></li>`)
    .join('')}</ul>`;

const nav = `<nav aria-label="Secciones"><a href="/">Inicio</a> · <a href="/gaming">Recargas de juegos</a> · <a href="/terminos">Términos y condiciones</a></nav>`;

interface Page {
  seo: Pick<SeoPage, 'path' | 'title' | 'description'>;
  body: string;
  ld: unknown[];
}

const homePage = (): Page => ({
  seo: HOME_SEO,
  body: `${nav}<h1>${esc(HOME_SEO.h1)}</h1><p>${esc(HOME_SEO.intro)}</p><h2>Recargas de juegos</h2>${gameLinks()}`,
  ld: [],
});

const gamingPage = (): Page => ({
  seo: GAMING_SEO,
  body: `${nav}<h1>${esc(GAMING_SEO.h1)}</h1><p>${esc(GAMING_SEO.intro)}</p><h2>Juegos y gift cards</h2>${gameLinks()}`,
  ld: [breadcrumb([{ name: 'Inicio', path: '/' }, { name: 'Recargas de juegos', path: '/gaming' }])],
});

const termsPage = (): Page => ({
  seo: TERMS_SEO,
  body: `${nav}<h1>${esc(TERMS_SEO.h1)}</h1><p>${esc(TERMS_SEO.intro)}</p>`,
  ld: [breadcrumb([{ name: 'Inicio', path: '/' }, { name: 'Términos y condiciones', path: '/terminos' }])],
});

const gamePage = (g: GameLanding): Page => {
  const p = `/gaming/${g.slug}`;
  return {
    // Mismo formato de título que GameLanding.tsx (useSEO).
    seo: { path: p, title: `${g.title} | Vortex`, description: g.description },
    body:
      `${nav}<h1>${esc(g.h1)}</h1><p>${esc(g.intro)}</p>` +
      `<h2>Qué necesitas</h2><ul>${g.requirements.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` +
      `<h2>Preguntas frecuentes</h2>${g.faqs.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')}` +
      `<h2>Otras recargas</h2>${gameLinks(g.slug)}`,
    ld: [
      breadcrumb([
        { name: 'Inicio', path: '/' },
        { name: 'Recargas de juegos', path: '/gaming' },
        { name: g.h1, path: p },
      ]),
      faqPage(g.faqs),
    ],
  };
};

/** Reemplaza el contenido de una etiqueta del <head> o falla si no está. */
const replaceOnce = (html: string, re: RegExp, value: string, what: string) => {
  if (!re.test(html)) throw new Error(`[seo-prerender] no se encontró ${what} en index.html`);
  return html.replace(re, value);
};

const render = (template: string, page: Page) => {
  const url = `${SITE_URL}${page.seo.path === '/' ? '' : page.seo.path}`;
  const t = esc(page.seo.title);
  const d = esc(page.seo.description);
  let html = template;
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${t}</title>`, '<title>');
  html = replaceOnce(html, /<meta name="description" content="[^"]*">/, `<meta name="description" content="${d}">`, 'description');
  html = replaceOnce(html, /<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${t}">`, 'og:title');
  html = replaceOnce(html, /<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${t}">`, 'twitter:title');
  html = replaceOnce(html, /<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${d}">`, 'og:description');
  html = replaceOnce(html, /<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${d}">`, 'twitter:description');
  html = replaceOnce(html, /<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${url}">`, 'og:url');
  html = replaceOnce(html, /<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${url}">`, 'canonical');
  if (page.ld.length) html = html.replace('</head>', `    ${page.ld.map(jsonLd).join('\n    ')}\n  </head>`);
  html = replaceOnce(html, /<div id="root"><\/div>/, `<div id="root"><main class="vx-seo">${page.body}</main></div>`, '#root');

  // Ningún texto indexable puede decir "streaming" (el dominio, los nombres
  // de archivo y el CSS de la marca sí lo contienen y no cuentan; los
  // datos estructurados JSON-LD sí se revisan).
  const text = html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<script(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/g, '')
    .replace(/https?:\/\/[^\s"'<>]+/g, '')
    .replace(/(src|href)="[^"]*"/g, '');
  const hit = text.match(/.{0,40}streaming.{0,40}/i);
  if (hit) throw new Error(`[seo-prerender] "streaming" en ${page.seo.path}: …${hit[0]}…`);
  return html;
};

export function seoPrerenderPlugin(): Plugin {
  let outDir = 'dist';
  let root = process.cwd();
  return {
    name: 'seo-prerender',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const indexPath = path.join(outDir, 'index.html');
      if (!fs.existsSync(indexPath)) return;
      const template = fs.readFileSync(indexPath, 'utf8');
      const pages = [gamingPage(), termsPage(), ...GAME_LANDINGS.map(gamePage)];
      for (const page of pages) {
        const file = path.join(outDir, page.seo.path, 'index.html');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, render(template, page));
      }
      // La portada al final: index.html también es la página que el hosting
      // devuelve para cualquier otra ruta de la app.
      fs.writeFileSync(indexPath, render(template, homePage()));
      console.log(`[seo-prerender] ${pages.length + 1} páginas con HTML propio (${path.relative(root, outDir)})`);
    },
  };
}
