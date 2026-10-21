import fs from 'fs/promises';
import path from 'path';
import { INDEXABLE_PATHS } from '../routes.config.js';

const OUTPUT_PATH = path.resolve(process.cwd(), 'public', 'sitemap.xml');
const LANDINGS_PATH = path.resolve(process.cwd(), 'src', 'data', 'gameLandings.ts');
const siteUrl = (process.env.SITE_URL || 'https://vortex-streaming.lovable.app').replace(/\/$/, '');

/** Lee los slugs de las páginas por juego desde src/data/gameLandings.ts */
const readGamePaths = async () => {
  try {
    const source = await fs.readFile(LANDINGS_PATH, 'utf8');
    const slugs = [...source.matchAll(/^\s{4}slug:\s*'([^']+)'/gm)].map((m) => m[1]);
    return slugs.map((slug) => `/gaming/${slug}`);
  } catch {
    return [];
  }
};

const buildUrlEntry = (route) => {
  const url = `${siteUrl}${route}`;
  const priority = route === '/' ? '1.0' : route.startsWith('/gaming/') ? '0.7' : '0.8';
  return `  <url>\n    <loc>${url}</loc>\n    <changefreq>weekly</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
};

const writeSitemap = async () => {
  const routes = [...INDEXABLE_PATHS, ...(await readGamePaths())];
  const content = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${routes
    .map(buildUrlEntry)
    .join('\n')}\n</urlset>\n`;
  await fs.writeFile(OUTPUT_PATH, content, 'utf8');
  console.log(`Generated sitemap at ${OUTPUT_PATH} (${routes.length} urls)`);
};

writeSitemap().catch((error) => {
  console.error('Failed to generate sitemap:', error);
  process.exit(1);
});
