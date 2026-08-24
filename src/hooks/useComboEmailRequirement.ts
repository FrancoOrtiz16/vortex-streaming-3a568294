import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Para cada combo (services.category === 'Combos') en `comboServiceIds`,
 * resuelve los nombres de sus servicios incluidos (combo_items) que exigen
 * el correo del cliente (services.requires_email).
 *
 * Se indexa por variant id en vez de depender de un único "combo
 * seleccionado": el prompt de correo se dispara antes de que el estado
 * `selected` de la tarjeta se actualice a la variante que el usuario
 * realmente está comprando (ver ensureAccountEmail en ProductCard), así que
 * atar el resultado a un solo id dejaba el aviso pegado al combo anterior
 * en cuanto el combo tuviera más de una variante.
 */
export function useComboEmailRequirementMap(comboServiceIds: string[]): Record<string, string[]> {
  const key = Array.from(new Set(comboServiceIds)).sort().join(',');
  const [map, setMap] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!key) {
      setMap({});
      return;
    }

    const ids = key.split(',');
    let cancelled = false;

    (async () => {
      const { data: comboItems, error: comboItemsError } = await supabase
        .from('combo_items')
        .select('combo_service_id, included_service_id')
        .in('combo_service_id', ids);

      if (cancelled) return;

      if (comboItemsError) {
        console.error('[useComboEmailRequirementMap] Error cargando combo_items:', comboItemsError);
        setMap({});
        return;
      }

      const includedIds = Array.from(
        new Set((comboItems || []).map((row) => row.included_service_id).filter(Boolean)),
      );

      if (includedIds.length === 0) {
        setMap({});
        return;
      }

      const { data: includedServices, error: servicesError } = await supabase
        .from('services')
        .select('id, name, requires_email')
        .in('id', includedIds);

      if (cancelled) return;

      if (servicesError) {
        console.error('[useComboEmailRequirementMap] Error cargando services incluidos:', servicesError);
        setMap({});
        return;
      }

      const serviceById = new Map(
        (includedServices || []).map((s: { id: string; name: string; requires_email: boolean }) => [s.id, s]),
      );

      const result: Record<string, string[]> = {};
      (comboItems || []).forEach((row: { combo_service_id: string; included_service_id: string }) => {
        const service = serviceById.get(row.included_service_id);
        if (service?.requires_email) {
          if (!result[row.combo_service_id]) result[row.combo_service_id] = [];
          result[row.combo_service_id].push(service.name);
        }
      });

      setMap(result);
    })();

    return () => { cancelled = true; };
  }, [key]);

  return map;
}
