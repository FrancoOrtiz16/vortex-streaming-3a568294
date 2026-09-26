import { useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Fuente única del número de WhatsApp del negocio: el que el admin carga en
 * Ajustes → "WhatsApp Admin" (app_settings.admin_whatsapp, legible por anon
 * vía la política "Anon can view public settings"). Antes todos los enlaces
 * de soporte, comprobantes, reseller, etc. usaban un número fijo en el
 * código y cambiarlo en Ajustes no tenía ningún efecto.
 *
 * Carga perezosa (recién cuando alguien lo pide) y un solo canal de Realtime
 * compartido, así un cambio en Ajustes se refleja en las pestañas abiertas
 * sin recargar. Mientras no cargó, o si la clave está vacía, se usa
 * `fallback` (el número histórico) para no generar un enlace sin destino.
 */

type Listener = () => void;

let cachedNumber: string | null = null;
let inFlight: Promise<void> | null = null;
let channel: ReturnType<typeof supabase.channel> | null = null;
const listeners = new Set<Listener>();

const notify = () => listeners.forEach((listener) => listener());

const applyValue = (raw: unknown) => {
  const value = typeof raw === 'string' ? raw.trim() : '';
  const next = value.replace(/[^0-9]/g, '') ? value : null;
  if (next === cachedNumber) return;
  cachedNumber = next;
  notify();
};

async function fetchNumber(): Promise<void> {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', 'admin_whatsapp')
      .maybeSingle();
    if (error) {
      console.warn('[adminWhatsAppStore] No se pudo cargar el WhatsApp admin:', error.message);
      return;
    }
    applyValue((data as { value?: unknown } | null)?.value);
  } catch (err) {
    console.warn('[adminWhatsAppStore] Error cargando el WhatsApp admin:', err);
  }
}

function ensureLoaded() {
  if (!inFlight) inFlight = fetchNumber();
  if (!channel) {
    try {
      channel = supabase
        .channel('app_settings_admin_whatsapp')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'app_settings', filter: 'key=eq.admin_whatsapp' },
          (payload: { new?: { value?: unknown } }) => applyValue(payload?.new?.value),
        )
        .subscribe();
    } catch (err) {
      console.warn('[adminWhatsAppStore] No se pudo abrir Realtime:', err);
    }
  }
}

/** Número actual (sincrónico). Dispara la carga si todavía no se pidió. */
export function getAdminWhatsAppNumber(fallback: string): string {
  ensureLoaded();
  return cachedNumber ?? fallback;
}

/** Espera a que el número esté cargado — para flujos que abren WhatsApp
 * enseguida (ej. el checkout), donde no se puede esperar a un re-render. */
export async function loadAdminWhatsAppNumber(fallback: string): Promise<string> {
  ensureLoaded();
  await inFlight;
  return cachedNumber ?? fallback;
}

const subscribe = (listener: Listener) => {
  listeners.add(listener);
  ensureLoaded();
  return () => {
    listeners.delete(listener);
  };
};

/** Igual que `getAdminWhatsAppNumber`, pero re-renderiza al cargar o cambiar. */
export function useAdminWhatsAppNumber(fallback: string): string {
  const current = useSyncExternalStore(subscribe, () => cachedNumber, () => null);
  return current ?? fallback;
}
