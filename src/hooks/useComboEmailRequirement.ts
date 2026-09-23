import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Para cada combo (services.category === 'Combos'), resuelve los nombres de
 * sus servicios incluidos (combo_items) que exigen el correo del cliente
 * (services.requires_email).
 *
 * Antes cada ProductCard pedía esto SOLO para sus propias variantes
 * (`.in('combo_service_id', ids)`), disparando su propio par de consultas
 * (combo_items + services) — con varias tarjetas de combo en el catálogo,
 * ese par se repetía una vez por tarjeta. Acá se cachea a nivel de módulo
 * y se comparte entre todas las instancias (mismo patrón que
 * useProviderStockMap.ts/useComboStockMap.ts): una sola consulta trae la
 * relación completa de TODOS los combos, sin importar cuántas tarjetas la
 * pidan al mismo tiempo.
 *
 * Se indexa por variant id en vez de depender de un único "combo
 * seleccionado": el prompt de correo se dispara antes de que el estado
 * `selected` de la tarjeta se actualice a la variante que el usuario
 * realmente está comprando (ver ensureAccountEmail en ProductCard), así que
 * atar el resultado a un solo id dejaba el aviso pegado al combo anterior
 * en cuanto el combo tuviera más de una variante.
 */
let comboEmailMap: Record<string, string[]> = {};
let comboPasswordMap: Record<string, string[]> = {};
let fetchedAt = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const CACHE_MS = 30_000;

function notify() {
  listeners.forEach((listener) => listener());
}

function fetchComboEmailRequirements(): Promise<void> {
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const { data: comboItems, error: comboItemsError } = await supabase
        .from('combo_items')
        .select('combo_service_id, included_service_id');

      if (comboItemsError) {
        console.error('[useComboEmailRequirementMap] Error cargando combo_items:', comboItemsError);
        return;
      }

      const includedIds = Array.from(
        new Set((comboItems || []).map((row) => row.included_service_id).filter(Boolean)),
      );

      if (includedIds.length === 0) {
        comboEmailMap = {};
        comboPasswordMap = {};
        fetchedAt = Date.now();
        notify();
        return;
      }

      const { data: includedServices, error: servicesError } = await supabase
        .from('services')
        .select('id, name, requires_email, requires_password')
        .in('id', includedIds);

      if (servicesError) {
        console.error('[useComboEmailRequirementMap] Error cargando services incluidos:', servicesError);
        return;
      }

      const serviceById = new Map(
        (includedServices || []).map((s: { id: string; name: string; requires_email: boolean; requires_password?: boolean }) => [s.id, s]),
      );

      const emailResult: Record<string, string[]> = {};
      const passwordResult: Record<string, string[]> = {};
      (comboItems || []).forEach((row: { combo_service_id: string; included_service_id: string }) => {
        const service = serviceById.get(row.included_service_id);
        if (service?.requires_email) {
          if (!emailResult[row.combo_service_id]) emailResult[row.combo_service_id] = [];
          emailResult[row.combo_service_id].push(service.name);
        }
        if (service?.requires_password) {
          if (!passwordResult[row.combo_service_id]) passwordResult[row.combo_service_id] = [];
          passwordResult[row.combo_service_id].push(service.name);
        }
      });

      comboEmailMap = emailResult;
      comboPasswordMap = passwordResult;
      fetchedAt = Date.now();
      notify();
    } catch (err) {
      console.error('[useComboEmailRequirementMap] Error inesperado:', err);
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getEmailSnapshot() {
  return comboEmailMap;
}

function getPasswordSnapshot() {
  return comboPasswordMap;
}

function useComboRequirementFetch(comboServiceIds: string[]) {
  const enabled = comboServiceIds.length > 0;

  useEffect(() => {
    if (!enabled) return;
    if (Date.now() - fetchedAt > CACHE_MS) {
      void fetchComboEmailRequirements();
    }
  }, [enabled]);
}

export function useComboEmailRequirementMap(comboServiceIds: string[]): Record<string, string[]> {
  useComboRequirementFetch(comboServiceIds);
  return useSyncExternalStore(subscribe, getEmailSnapshot);
}

/** Mismo dato que useComboEmailRequirementMap pero para requires_password:
 * qué servicios incluidos en cada combo (por nombre) exigen que el cliente
 * escriba su propia contraseña. Comparte la misma consulta/caché — no
 * dispara un fetch aparte. */
export function useComboPasswordRequirementMap(comboServiceIds: string[]): Record<string, string[]> {
  useComboRequirementFetch(comboServiceIds);
  return useSyncExternalStore(subscribe, getPasswordSnapshot);
}
