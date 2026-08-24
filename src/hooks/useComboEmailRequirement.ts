import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Un combo (fila de `services` con category === 'Combos') puede incluir un
 * servicio individual marcado con `requires_email = true`. Este hook resuelve
 * los nombres de los servicios incluidos (vía `combo_items`) que exigen el
 * correo del cliente, para poder pedirlo antes de agregar el combo al
 * carrito — igual que ya se hace cuando ese mismo servicio se compra suelto.
 */
export function useComboEmailRequirement(comboServiceId: string | undefined): string[] {
  const [requiredServiceNames, setRequiredServiceNames] = useState<string[]>([]);

  useEffect(() => {
    if (!comboServiceId) {
      setRequiredServiceNames([]);
      return;
    }

    let cancelled = false;

    (async () => {
      const { data: comboItems, error: comboItemsError } = await supabase
        .from('combo_items')
        .select('included_service_id')
        .eq('combo_service_id', comboServiceId);

      if (cancelled) return;

      if (comboItemsError) {
        console.error('[useComboEmailRequirement] Error cargando combo_items:', comboItemsError);
        setRequiredServiceNames([]);
        return;
      }

      const includedIds = (comboItems || [])
        .map((row: { included_service_id: string }) => row.included_service_id)
        .filter(Boolean);

      if (includedIds.length === 0) {
        setRequiredServiceNames([]);
        return;
      }

      const { data: includedServices, error: servicesError } = await supabase
        .from('services')
        .select('name, requires_email')
        .in('id', includedIds);

      if (cancelled) return;

      if (servicesError) {
        console.error('[useComboEmailRequirement] Error cargando services incluidos:', servicesError);
        setRequiredServiceNames([]);
        return;
      }

      setRequiredServiceNames(
        (includedServices || [])
          .filter((s: { requires_email: boolean }) => s.requires_email)
          .map((s: { name: string }) => s.name),
      );
    })();

    return () => { cancelled = true; };
  }, [comboServiceId]);

  return requiredServiceNames;
}
