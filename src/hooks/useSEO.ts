import { useEffect } from 'react';
import { NOINDEX_PATHS } from '../../routes.config.js';

const SITE_URL = 'https://vortex-streaming.lovable.app';

interface SEOOptions {
  title: string;
  description: string;
  path: string;
  noindex?: boolean;
}


function setMetaTag(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonicalLink(href: string) {
  let el = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

/** Actualiza title, meta description y canonical según la ruta actual, ya que la app es una SPA sin SSR. */
export function useSEO({ title, description, path, noindex = false }: SEOOptions) {
  const excludeFromSearch = noindex || NOINDEX_PATHS.includes(path.replace(/\/+$/, '') || '/');
  useEffect(() => {
    const url = `${SITE_URL}${path}`;
    document.title = title;
    setMetaTag('name', 'description', description);
    setMetaTag('property', 'og:title', title);
    setMetaTag('name', 'twitter:title', title);
    setMetaTag('property', 'og:description', description);
    setMetaTag('name', 'twitter:description', description);
    setMetaTag('property', 'og:url', url);
    setMetaTag('name', 'robots', excludeFromSearch ? 'noindex, follow' : 'index, follow');
    setCanonicalLink(url);
  }, [title, description, path, excludeFromSearch]);
}

