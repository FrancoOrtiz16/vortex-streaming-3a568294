import { useSyncExternalStore } from 'react';

/**
 * Selector "¿Con qué WhatsApp enviar?": antes de abrir cualquier mensaje de
 * WhatsApp se le pregunta al usuario si quiere la app nativa (whatsapp://)
 * o WhatsApp Web (web.whatsapp.com). El diálogo vive una sola vez en App.tsx
 * (WhatsAppChooserDialog) y sobrevive a navegaciones, así el mensaje del
 * checkout se puede ofrecer después de redirigir al panel.
 *
 * - Código que abre WhatsApp a mano (window.location / window.open): llamar
 *   a openWhatsApp(url) con cualquier enlace de WhatsApp.
 * - Enlaces <a href> de WhatsApp (wa.me, api.whatsapp.com, whatsapp://),
 *   incluidos los que se crean y se clickean por código: los intercepta
 *   installWhatsAppLinkInterceptor, no hace falta tocarlos.
 */

export interface WhatsAppTarget {
  /** Solo dígitos, con código de país; vacío = elegir el contacto en WhatsApp. */
  phone: string;
  text: string;
}

export interface WhatsAppChooserRequest extends WhatsAppTarget {
  /** Texto opcional para explicar por qué hay que enviarlo (ej. el comprobante del checkout). */
  reason?: string;
  /** false = no se cierra tocando afuera ni con Escape (hay que elegir o cancelar a propósito). */
  dismissible?: boolean;
}

type Listener = () => void;

let current: WhatsAppChooserRequest | null = null;
const listeners = new Set<Listener>();
const notify = () => listeners.forEach((listener) => listener());

/** Saca número y texto de un enlace wa.me, api.whatsapp.com, web.whatsapp.com o whatsapp://send. */
export function parseWhatsAppUrl(url: string): WhatsAppTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const text = parsed.searchParams.get('text') ?? '';
  if (parsed.protocol === 'whatsapp:') {
    return { phone: (parsed.searchParams.get('phone') ?? '').replace(/[^0-9]/g, ''), text };
  }
  if (host === 'wa.me' || host === 'www.wa.me') {
    return { phone: parsed.pathname.replace(/[^0-9]/g, ''), text };
  }
  if (host === 'api.whatsapp.com' || host === 'web.whatsapp.com' || host === 'whatsapp.com' || host === 'www.whatsapp.com') {
    if (!parsed.pathname.startsWith('/send')) return null;
    return { phone: (parsed.searchParams.get('phone') ?? '').replace(/[^0-9]/g, ''), text };
  }
  return null;
}

export function isWhatsAppUrl(url: string): boolean {
  return parseWhatsAppUrl(url) !== null;
}

const query = ({ phone, text }: WhatsAppTarget) =>
  [phone ? `phone=${phone}` : '', text ? `text=${encodeURIComponent(text)}` : ''].filter(Boolean).join('&');

export const buildWhatsAppAppUrl = (target: WhatsAppTarget) => `whatsapp://send?${query(target)}`;
export const buildWhatsAppWebUrl = (target: WhatsAppTarget) => `https://web.whatsapp.com/send?${query(target)}`;

/**
 * Pregunta con qué WhatsApp abrir el mensaje. `url` es cualquier enlace de
 * WhatsApp (ver parseWhatsAppUrl); si no se reconoce, se abre tal cual.
 */
export function openWhatsApp(url: string, options: Pick<WhatsAppChooserRequest, 'reason' | 'dismissible'> = {}) {
  const target = parseWhatsAppUrl(url);
  if (!target) {
    window.location.href = url;
    return;
  }
  current = { ...target, ...options };
  notify();
}

export function closeWhatsAppChooser() {
  if (!current) return;
  current = null;
  notify();
}

export function useWhatsAppChooserRequest() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => null,
  );
}

/**
 * Intercepta (en fase de captura) los clics en enlaces de WhatsApp de toda
 * la página y abre el selector en su lugar. Devuelve la función para
 * desinstalarlo.
 */
export function installWhatsAppLinkInterceptor(): () => void {
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor || anchor.dataset.whatsappDirect !== undefined) return;
    const href = anchor.getAttribute('href') ?? '';
    if (!isWhatsAppUrl(href)) return;
    event.preventDefault();
    openWhatsApp(href);
  };
  document.addEventListener('click', onClick, true);
  return () => document.removeEventListener('click', onClick, true);
}
