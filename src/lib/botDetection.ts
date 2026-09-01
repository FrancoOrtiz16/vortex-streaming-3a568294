// Lista heurística de user agents de bots/crawlers/herramientas automatizadas
// conocidas. No es infalible (un bot puede falsear su user agent), pero
// cubre los casos más comunes que ensucian la analítica de visitantes:
// buscadores, redes sociales generando previews, monitores de uptime,
// scrapers de IA y navegadores headless/de automatización.
const BOT_PATTERNS: RegExp[] = [
  /bot\b/i,
  /spider/i,
  /crawl/i,
  /slurp/i,
  /mediapartners/i,
  /facebookexternalhit/i,
  /whatsapp/i,
  /telegram/i,
  /headless/i,
  /phantomjs/i,
  /puppeteer/i,
  /playwright/i,
  /selenium/i,
  /webdriver/i,
  /python-requests/i,
  /python-urllib/i,
  /scrapy/i,
  /curl\//i,
  /wget\//i,
  /go-http-client/i,
  /okhttp/i,
  /node-fetch/i,
  /axios\//i,
  /postmanruntime/i,
  /pingdom/i,
  /statuscake/i,
];

export function isBotUserAgent(userAgent?: string | null): boolean {
  if (!userAgent) return false;
  return BOT_PATTERNS.some((pattern) => pattern.test(userAgent));
}
